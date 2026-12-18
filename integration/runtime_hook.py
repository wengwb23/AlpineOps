# Loaded by the colleague's original Windows bootstrap before the desktop entry.
def alpine_install():
    import importlib.util
    import sys
    from pathlib import Path

    root = Path(sys._MEIPASS) / 'alpine_alg'
    for name in ('demand_forecast', 'recent_forecast', 'task_attributes',
                 'adp_value', 'dynamic_dispatch'):
        spec = importlib.util.spec_from_file_location(name, root / (name+'.py'))
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    # Preserve the colleague's custom-map path, converter and validation.
    import geo_scenarios
    from dynamic_dispatch import ConfigError, field_number

    original = geo_scenarios.create_bundle
    def create_bundle(body, *args, **kwargs):
        data, region = original(body, *args, **kwargs)
        dynamic = body.get('dynamic')
        if isinstance(dynamic,dict) and dynamic.get('enabled') is True:
            vehicles = data['vehicle_profile']['vehicles']
            upper = min(v['capacity_kg'] for v in vehicles)
            small = field_number(dynamic.get('light_capacity_kg',0),
                                 'dynamic.light_capacity_kg','小车载重（kg）',0,upper)
            if small:
                if len(vehicles)<2 or small>=upper:
                    raise ConfigError('dynamic.light_capacity_kg','混合车队至少需要两辆车，小车载重须小于常规载重')
                for v in vehicles[1::2]:
                    v['capacity_kg'] = small
        return data, region
    geo_scenarios.create_bundle = create_bundle

alpine_install()
del alpine_install
