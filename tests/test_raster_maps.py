import base64
from io import BytesIO
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parents[1] / 'app'))
from PIL import Image, ImageDraw, TiffImagePlugin
from raster_maps import prepare_raster, RasterMapError
from backend import Store


def image_body(fmt='PNG', tags=None):
    im = Image.new('RGB', (100, 80), '#abc9a2')
    stream = BytesIO()
    kwargs = dict(tiffinfo=tags) if tags else {}
    im.save(stream, fmt, **kwargs)
    return dict(name='测试地图.' + fmt.lower(), base64=base64.b64encode(stream.getvalue()).decode())


def geotags(crs=4326, pixel_type=1, matrix=None):
    t = TiffImagePlugin.ImageFileDirectory_v2()
    model = 2 if crs == 4326 else 1
    key = 2048 if model == 2 else 3072
    t[34735] = (1, 1, 0, 3, 1024, 0, 1, model, 1025, 0, 1, pixel_type, key, 0, 1, crs)
    t.tagtype[34735] = 3
    if matrix:
        t[34264] = tuple(matrix); t.tagtype[34264] = 12
    else:
        t[33550] = (0.001, 0.001, 0.0) if crs == 4326 else (10.0, 10.0, 0.0)
        t[33922] = (0.0, 0.0, 0.0, 87.0, 49.0, 0.0) if crs == 4326 else (0.0, 0.0, 0.0, 9600000.0, 6200000.0, 0.0)
        t.tagtype[33550] = 12; t.tagtype[33922] = 12
    return t


class RasterTest(unittest.TestCase):
    def test_control_point_preview_and_import_preserve_calibration(self):
        body = image_body()
        body['control_points'] = [dict(x=0, y=0, lon=87, lat=49),
                                  dict(x=100, y=0, lon=87.1, lat=49),
                                  dict(x=0, y=80, lon=87, lat=48.92)]
        scratch = Path(__file__).resolve().parents[1] / '.test-work'
        scratch.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=scratch) as directory:
            store = Store(directory)
            try:
                preview = store.action('/api/maps/raster/preview', body)['preview']
                self.assertEqual(preview['calibration']['point_count'], 3)
                self.assertTrue(preview['thumbnail'].startswith('data:image/png;base64,'))
                result = store.action('/api/maps/raster/import', {**body, 'confirmed': True})
                saved = result['state']['map']
                self.assertEqual(saved['calibration']['point_count'], 3)
                self.assertEqual(saved['background']['calibration']['method'], 'control_points_affine')
                self.assertTrue((Path(directory) / saved['background']['url'].lstrip('/')).exists())
            finally:
                store.close()

    def test_control_points_warp_rotated_picture_to_wgs84(self):
        image = Image.new('RGB', (100, 80), 'white')
        ImageDraw.Draw(image).rectangle((16, 26, 24, 34), fill='red')
        stream = BytesIO(); image.save(stream, 'PNG')
        def point(x, y):
            return dict(x=x, y=y, lon=87 + .0001*x + .0001*y,
                        lat=49 + .0001*x - .0001*y)
        body = dict(name='旋转地图', base64=base64.b64encode(stream.getvalue()).decode(),
                    control_points=[point(0, 0), point(100, 0), point(0, 80), point(100, 80)])
        result = prepare_raster(body)
        meta = result['metadata']
        self.assertFalse(meta['requires_bounds'])
        self.assertTrue(meta['georeferenced'])
        self.assertAlmostEqual(meta['bounds']['east'], 87.018)
        self.assertEqual(meta['calibration']['point_count'], 4)
        self.assertLess(meta['calibration']['max_error_m'], .01)
        warped = Image.open(BytesIO(result['png_bytes'])).convert('RGBA')
        self.assertEqual(warped.getpixel((0, 0))[3], 0)
        target_lon, target_lat = point(20, 30)['lon'], point(20, 30)['lat']
        px = round((target_lon-meta['bounds']['west'])/(meta['bounds']['east']-meta['bounds']['west'])*warped.width)
        py = round((meta['bounds']['north']-target_lat)/(meta['bounds']['north']-meta['bounds']['south'])*warped.height)
        color = warped.getpixel((px, py))
        self.assertGreater(color[0], 180)
        self.assertLess(color[1], 100)

    def test_control_points_reject_collinear_and_conflicting_bounds(self):
        body = image_body()
        body['control_points'] = [dict(x=x, y=x, lon=87+x*.001, lat=49-x*.001) for x in (0, 20, 40)]
        with self.assertRaisesRegex(RasterMapError, '直线'):
            prepare_raster(body)
        body['bounds'] = dict(west=87, east=87.1, south=48.9, north=49)
        with self.assertRaisesRegex(RasterMapError, '选择一种'):
            prepare_raster(body)

    def test_inconsistent_control_point_warns_about_residual(self):
        body = image_body()
        body['control_points'] = [dict(x=0, y=0, lon=87, lat=49),
                                  dict(x=100, y=0, lon=87.1, lat=49),
                                  dict(x=0, y=80, lon=87, lat=48.92),
                                  dict(x=100, y=80, lon=87.11, lat=48.92)]
        result = prepare_raster(body)
        self.assertGreater(result['metadata']['calibration']['max_error_m'], 20)
        self.assertTrue(result['metadata']['requires_calibration_review'])
        self.assertTrue(any('残差' in warning for warning in result['metadata']['warnings']))

    def test_image_preview_requires_bounds_and_manual_import(self):
        body = image_body()
        r = prepare_raster(body)
        self.assertTrue(r['metadata']['requires_bounds'])
        self.assertEqual(r['metadata']['width'], 100)
        body['bounds'] = dict(west=87, east=87.1, south=48.9, north=49)
        r = prepare_raster(body)
        self.assertFalse(r['metadata']['requires_bounds'])
        self.assertFalse(r['metadata']['georeferenced'])
        self.assertEqual(r['original_bytes'][:8], b'\x89PNG\r\n\x1a\n')

    def test_geotiff4326_area_bounds(self):
        r = prepare_raster(image_body('TIFF', geotags()))
        m = r['metadata']
        self.assertTrue(m['georeferenced'])
        self.assertAlmostEqual(m['bounds']['west'], 87)
        self.assertAlmostEqual(m['bounds']['east'], 87.1)
        self.assertAlmostEqual(m['bounds']['south'], 48.92)

    def test_pixel_point_half_pixel(self):
        m = prepare_raster(image_body('TIFF', geotags(pixel_type=2)))['metadata']
        self.assertAlmostEqual(m['bounds']['west'], 86.9995)
        self.assertAlmostEqual(m['bounds']['north'], 49.0005)

    def test_mercator_resampled(self):
        r = prepare_raster(image_body('TIFF', geotags(3857)))
        self.assertTrue(r['metadata']['georeferenced'])
        self.assertEqual(r['metadata']['source_crs'], 'EPSG:3857')
        self.assertTrue(40 < r['metadata']['bounds']['north'] < 60)
        self.assertEqual(Image.open(BytesIO(r['png_bytes'])).size, (100, 80))

    def test_rotated_unsupported_requires_manual(self):
        mat=(.001,.0001,0,87,.0001,-.001,0,49,0,0,1,0,0,0,0,1)
        m = prepare_raster(image_body('TIFF', geotags(matrix=mat)))['metadata']
        self.assertTrue(m['requires_bounds'])
        self.assertIn('旋转', m['warnings'][0])

    def test_unsupported_projection_not_silently_georeferenced(self):
        m = prepare_raster(image_body('TIFF', geotags(32645)))['metadata']
        self.assertTrue(m['requires_bounds'])
        self.assertFalse(m['georeferenced'])

    def test_invalid_input_and_bounds(self):
        with self.assertRaises(RasterMapError): prepare_raster(dict(name='bad', base64='bad!'))
        b=image_body();b['bounds']=dict(west=89,east=87,south=49,north=50)
        with self.assertRaises(RasterMapError): prepare_raster(b)

    def test_scalar_dem_not_clipped(self):
        stream=BytesIO();Image.new('I;16',(20,20)).save(stream,'TIFF')
        with self.assertRaisesRegex(RasterMapError,'高程'):
            prepare_raster(dict(name='dem.tif',base64=base64.b64encode(stream.getvalue()).decode()))

if __name__ == '__main__': unittest.main()
