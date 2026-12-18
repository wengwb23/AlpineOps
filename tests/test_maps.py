"""Non-destructive map workspaces, topology, raster intake and source migration."""
import base64
import copy
import io
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile
from PIL import Image

APP=Path(__file__).resolve().parents[1]/'app'
SPEC=importlib.util.spec_from_file_location('maps_backend',APP/'backend.py')
b=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(b)


def graph():
    return dict(format='network',name='测试园区',bounds=dict(west=120,south=30,east=120.02,north=30.02),data=dict(
        nodes=[dict(id='A',name='入口',lon=120.002,lat=30.002,type='depot'),dict(id='B',name='站点',lon=120.018,lat=30.018,type='delivery')],
        roads=[dict(id='AB',**{'from':'A','to':'B'},status='passable',directed=False,coordinates=[[120.002,30.002],[120.012,30.003],[120.018,30.018]])]))


def raster(with_bounds=True):
    binary=io.BytesIO();Image.new('RGB',(100,80),'#8aa981').save(binary,'PNG')
    data=dict(name='测试底图.png',base64=base64.b64encode(binary.getvalue()).decode())
    if with_bounds:data['bounds']=dict(west=120,south=30,east=120.02,north=30.02)
    return data


class MapTest(unittest.TestCase):
    def setUp(self):
        scratch=Path(__file__).resolve().parents[1]/'.test-work';scratch.mkdir(exist_ok=True)
        self.tmp=tempfile.TemporaryDirectory(dir=scratch);self.store=b.Store(self.tmp.name)
    def tearDown(self):
        self.store.close();self.tmp.cleanup()

    def test_migrate_legacy_database_preserves_records(self):
        original=self.store.get();self.assertEqual(len(original['vehicles']),3)
        self.assertEqual(original['map']['id'],'MAP-LEGACY')
        self.assertEqual(len(self.store.maps()['maps']),1)
        self.assertEqual(original['map']['version'],1)
        self.assertEqual(len(original['history']),1)

    def test_legacy_migration_creates_pre_upgrade_database_backup(self):
        state=self.store.get();state.pop('map');state['meta'].pop('app_version')
        self.store.db.execute('UPDATE state SET payload=? WHERE id=1',(json.dumps(state),));self.store.db.commit()
        (self.store.uploads/'IMG-USER.png').write_bytes(b'user-original')
        self.store.close();self.store=b.Store(self.tmp.name)
        backups=list((Path(self.tmp.name)/'backups').glob('alpineops-pre-v1.3-*.sqlite3'))
        self.assertEqual(len(backups),1)
        old=sqlite3.connect(backups[0]);payload=json.loads(old.execute('SELECT payload FROM state').fetchone()[0]);old.close()
        self.assertNotIn('app_version',payload['meta']);self.assertEqual(len(payload['orders']),8)
        self.assertEqual((self.store.uploads/'IMG-USER.png').read_bytes(),b'user-original')

    def test_live_history_retains_capture_clock(self):
        sid=self.store.get()['history'][0]['id']
        state=self.store.get();state['meta']['mode']='live';state['meta']['clock']='2025-01-01T12:00:00+08:00'
        self.store.db.execute('UPDATE snapshots SET payload=? WHERE id=?',(json.dumps(state),sid));self.store.db.commit()
        historical=self.store.snapshot(sid)
        self.assertEqual(historical['meta']['clock'],'2025-01-01T12:00:00+08:00')

    def test_raster_preview_has_zero_writes_then_workspace_switch(self):
        before=self.store.get();files=list(self.store.uploads.iterdir())
        preview=self.store.action('/api/maps/raster/preview',raster())['preview']
        self.assertTrue(preview['thumbnail'].startswith('data:image/png;base64,'))
        self.assertEqual(before,self.store.get());self.assertEqual(files,list(self.store.uploads.iterdir()))
        result=self.store.action('/api/maps/raster/import',{**raster(), 'confirmed':True})
        mid=result['state']['map']['id'];self.assertEqual(result['state']['vehicles'],[])
        self.assertEqual(len(self.store.maps()['maps']),2)
        self.assertTrue((self.store.uploads/(mid+'.png')).exists())
        self.assertEqual(result['state']['nodes'],[])
        self.store.action('/api/maps/switch',{'map_id':'MAP-LEGACY'})
        self.assertEqual(len(self.store.get()['vehicles']),3)
        self.store.action('/api/maps/switch',{'map_id':mid})
        self.assertEqual(self.store.get()['map']['background']['bounds'],raster()['bounds'])

    def test_missing_raster_bounds_preview_but_import_rejected(self):
        info=self.store.action('/api/maps/raster/preview',raster(False))['preview']
        self.assertTrue(info['requires_bounds']);self.assertIsNone(info['bounds'])
        with self.assertRaises(ValueError):self.store.action('/api/maps/raster/import',{**raster(False),'confirmed':True})
        self.assertEqual(len(list(self.store.uploads.iterdir())),0)
        self.assertEqual(len(self.store.maps()['maps']),1)

    def test_vector_import_topology_and_invalid_batch_atomic(self):
        result=self.store.action('/api/maps/import',{**graph(),'confirmed':True})
        state=result['state'];road=state['roads'][0]
        self.assertEqual(len(road['geometry']),3);self.assertEqual(state['nodes'][0]['x'],100)
        bad=graph();bad['data']['roads'][0]['to']='MISSING'
        with self.assertRaises(ValueError):self.store.action('/api/maps/import',{**bad,'confirmed':True})
        self.assertEqual(self.store.get()['map']['id'],state['map']['id'])
        self.assertEqual(len(self.store.maps()['maps']),2)

    def test_edit_raster_graph_retains_background_and_version(self):
        state=self.store.action('/api/maps/raster/import',{**raster(),'confirmed':True})['state']
        bg=state['map']['background']
        edited=self.store.action('/api/maps/edit',{**graph()['data'],'expected_version':1})['state']
        self.assertEqual(edited['map']['background'],bg);self.assertEqual(edited['map']['version'],2)
        self.assertEqual(edited['nodes'][0]['y'],630)
        with self.assertRaises(b.ApiError):self.store.action('/api/maps/edit',{**graph()['data'],'expected_version':1})
        self.store.action('/api/import',dict(kind='vehicles',records=[dict(id='V1',node_id='A')]))
        with self.assertRaises(b.ApiError):self.store.action('/api/maps/edit',dict(nodes=[],roads=[],expected_version=2))
        self.assertEqual(len(self.store.get()['nodes']),2)

    def test_geojson_endpoints_and_direction(self):
        geo={'type':'FeatureCollection','features':[{'type':'Feature','properties':{'id':'R1','directed':True},'geometry':{'type':'LineString','coordinates':[[120,30],[120.01,30.01]]}}]}
        preview=self.store.action('/api/maps/preview',dict(format='geojson',data=geo))['preview']
        self.assertEqual(len(preview['nodes']),2);self.assertTrue(preview['roads'][0]['directed'])
        self.assertTrue(preview['warnings'])

    def test_malformed_geojson_geometry_is_validation_error(self):
        geo={'type':'FeatureCollection','features':[{'type':'Feature','geometry':[]}]}
        with self.assertRaisesRegex(ValueError,'geometry 必须为对象'):
            self.store.action('/api/maps/preview',dict(format='geojson',data=geo))

    def test_backup_includes_all_workspaces_and_original_raster(self):
        s=self.store.action('/api/maps/raster/import',{**raster(),'confirmed':True})['state'];mid=s['map']['id']
        binary=self.store.backup()
        with zipfile.ZipFile(io.BytesIO(binary)) as archive:
            names=archive.namelist();self.assertTrue(any(mid+'-original.png' in n for n in names))
            db=sqlite3.connect(':memory:');db.deserialize(archive.read('AlpineOps-backup/alpineops.sqlite3'))
            self.assertEqual(db.execute('SELECT count(*) FROM map_workspaces').fetchone()[0],2);db.close()

    def test_supplied_geotiff_network_and_gps_workflow(self):
        samples=APP.parent/'samples'
        tif=(samples/'地图示例-WGS84.tif').read_bytes()
        mapped=self.store.action('/api/maps/raster/import',dict(name='青岚园区',base64=base64.b64encode(tif).decode(),confirmed=True))['state']
        self.assertEqual(mapped['map']['bounds'],dict(west=120.1,south=30.2,east=120.112,north=30.208))
        network=json.loads((samples/'路网示例.json').read_text(encoding='utf-8'))
        checked=self.store.action('/api/maps/preview',dict(format='network',data=network))['preview']
        self.assertEqual((checked['node_count'],checked['road_count']),(5,6))
        attached=self.store.action('/api/maps/edit',{**network,'expected_version':mapped['map']['version']})['state']
        self.assertEqual(attached['map']['version'],2)
        gps=json.loads((samples/'园区轨迹示例.json').read_text(encoding='utf-8'))
        intake=self.store.action('/api/telemetry',gps)
        self.assertEqual(intake['imported'],3)
        self.assertEqual(intake['state']['vehicles'][0]['road_id'],'RL01')
        self.assertEqual(len(intake['state']['telemetry']),3)
        with zipfile.ZipFile(io.BytesIO(self.store.backup())) as archive:
            self.assertTrue(any(name.endswith('-original.tif') for name in archive.namelist()))

    def test_gps_intake_known_capability_and_stale_position(self):
        self.store.action('/api/maps/import',{**graph(),'confirmed':True})
        body={'records':[dict(id='GPS1',vehicle_id='V1',lon=120.006,lat=30.0025,measured_at=b.CLOCK,accuracy_m=2,source='测试文件')]}
        preview=self.store.action('/api/telemetry/preview',body)
        self.assertEqual(self.store.get()['vehicles'],[])
        self.store.action('/api/telemetry',body)
        p=self.store.action('/api/plan',{})['plan'];self.assertEqual(p['status'],'infeasible')
        self.store.action('/api/import',dict(kind='vehicles',records=[dict(id='V1',battery=80,capacity_kg=80)]))
        self.assertTrue(self.store.get()['vehicles'][0]['battery_known'])
        p=self.store.action('/api/plan',{})['plan'];self.assertEqual(p['status'],'ready')
        self.store.action('/api/advance',{'seconds':31})
        p=self.store.action('/api/plan',{})['plan'];self.assertIn('30 秒',p['routes'][0]['reason'])

    def test_editing_occupied_road_does_not_teleport_vehicle(self):
        state=self.store.action('/api/maps/import',{**graph(),'confirmed':True})['state']
        self.store.action('/api/import',dict(kind='vehicles',records=[dict(id='V1',road_id='AB',progress=.5)]))
        before=self.store.get()
        edited=copy.deepcopy(graph()['data'])
        edited['roads'][0]['coordinates'][1]=[120.013,30.003]
        with self.assertRaisesRegex(b.ApiError,'不能修改其几何'):
            self.store.action('/api/maps/edit',{**edited,'expected_version':state['map']['version']})
        after=self.store.get()
        self.assertEqual(after['map']['version'],before['map']['version'])
        self.assertEqual(after['vehicles'][0]['x'],before['vehicles'][0]['x'])

    def test_changed_road_geometry_requires_new_conditions(self):
        state=self.store.action('/api/maps/import',{**graph(),'confirmed':True})['state']
        obs=dict(id='TEMP1',road_id='AB',field='temperature',value=2,measured_at=b.CLOCK,source='测试仪器')
        self.store.action('/api/import',dict(kind='observations',records=[obs]))
        edited=copy.deepcopy(graph()['data'])
        edited['roads'][0]['coordinates'][1]=[120.013,30.003]
        result=self.store.action('/api/maps/edit',{**edited,'expected_version':state['map']['version']})
        road=result['state']['roads'][0]
        self.assertEqual(road['status'],'unknown')
        self.assertEqual(road['weather'],{})
        self.assertTrue(any('重新核验' in warning for warning in result['warnings']))

    def test_clock_age_does_not_invalidate_unchanged_fresh_measurements(self):
        p=self.store.action('/api/plan',{})['plan']
        self.store.action('/api/advance',{'seconds':1})
        result=self.store.action('/api/dispatch',{'plan_id':p['id']})
        self.assertEqual(result['plan']['status'],'dispatched')


if __name__=='__main__':unittest.main()
