"""Preflight warnings for imported road-network geometry and direction."""
import importlib.util
from pathlib import Path
import unittest


SOURCE=Path(__file__).resolve().parents[1]/'app'/'map_data.py'
SPEC=importlib.util.spec_from_file_location('map_validation',SOURCE)
map_data=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(map_data)


def network(directed=True, origin='A', destination='B', length=None):
    road=dict(id='R1',**{'from':origin,'to':destination},directed=directed)
    if length is not None:
        road['length_km']=length
    return dict(format='network',bounds=dict(west=119.99,south=29.99,east=120.02,north=30.01),data=dict(
        nodes=[dict(id='A',lon=120,lat=30,type='depot'),dict(id='B',lon=120.01,lat=30,type='delivery')],
        roads=[road]))


class MapValidationTest(unittest.TestCase):
    def test_one_way_outbound_warns_that_delivery_cannot_return(self):
        preview=map_data.prepare_network(network())
        self.assertTrue(any('节点 B 无法返回 A' in w for w in preview['warnings']))
        self.assertTrue(any('配送点（B）无法返回任一配送站' in w for w in preview['warnings']))
        self.assertFalse(any('从任一配送站都无法到达' in w for w in preview['warnings']))

    def test_one_way_inbound_warns_that_delivery_is_unreachable(self):
        preview=map_data.prepare_network(network(origin='B',destination='A'))
        self.assertTrue(any('节点 A 无法到达 B' in w for w in preview['warnings']))
        self.assertTrue(any('从任一配送站都无法到达 1 个配送点（B）' in w for w in preview['warnings']))

    def test_two_way_road_does_not_generate_direction_warning(self):
        preview=map_data.prepare_network(network(directed=False))
        self.assertFalse(any('单行方向' in w or '按道路方向' in w for w in preview['warnings']))

    def test_round_trip_one_way_pair_does_not_generate_direction_warning(self):
        body=network()
        body['data']['roads'].append(dict(id='R2',**{'from':'B','to':'A'},directed=True))
        preview=map_data.prepare_network(body)
        self.assertFalse(any('单行方向' in w or '按道路方向' in w for w in preview['warnings']))

    def test_large_length_mismatch_shows_values_and_action(self):
        preview=map_data.prepare_network(network(length=4))
        warning=next(w for w in preview['warnings'] if '填写长度' in w)
        self.assertIn('道路 R1',warning)
        self.assertIn('4.0000 km',warning)
        self.assertIn('按折线坐标约',warning)
        self.assertIn('选路与 ETA',warning)
        self.assertEqual(preview['roads'][0]['length_km'],4)

    def test_disconnected_network_names_representative_nodes(self):
        body=network(directed=False)
        body['data']['nodes'].append(dict(id='C',lon=120.015,lat=30,type='junction'))
        preview=map_data.prepare_network(body)
        self.assertTrue(any('2 个不连通分区' in w and 'A、C' in w for w in preview['warnings']))


if __name__=='__main__':
    unittest.main()
