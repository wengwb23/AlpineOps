import json,subprocess,tempfile,unittest
from pathlib import Path
from test_snowline import backend
from geo_scenarios import defaults,load_region

class ShowcaseTest(unittest.TestCase):
    def test_real_comparison_through_frontend(self):
        with tempfile.TemporaryDirectory() as directory:
            store=backend.Store(directory)
            try:
                state=store.action('/api/geo/simulate',dict(region_id='kanas',**defaults(load_region('kanas')),dynamic=dict(enabled=True,count=4,min_gap=4,max_gap=12,seed=7)))['state']
                fixture=Path(directory)/'showcase.json';fixture.write_text(json.dumps(state,ensure_ascii=False),encoding='utf-8')
                result=subprocess.run(['node',str(Path(__file__).with_name('test_frontend_showcase.cjs')),str(fixture)],capture_output=True,text=True,encoding='utf-8')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr)
            finally:store.db.close()

if __name__=='__main__':unittest.main()
