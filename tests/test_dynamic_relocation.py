import copy
import unittest
from unittest.mock import patch

from test_snowline import backend
from dynamic_dispatch import calculate_dynamic, settings


class DynamicRelocationTest(unittest.TestCase):
    def test_moves_unstarted_light_order_for_capacity_constrained_arrival(self):
        nodes = [dict(id=n) for n in ('P', 'Q', 'L', 'H')]
        edges = [
            dict(from_node='P', to_node=node, bidirectional=True, edge_id=node,
                 distance_km=cost, travel_time_min=cost, risk=0)
            for node, cost in [('Q', 1), ('L', 3), ('H', 4)]
        ]
        vehicles = [
            dict(vehicle_id='G01', start_node='P', capacity_kg=10, max_route_time_min=20),
            dict(vehicle_id='G02', start_node='Q', capacity_kg=2, max_route_time_min=20),
        ]
        data = dict(orders=[], vehicle_profile=dict(vehicles=vehicles),
                    road_network=dict(nodes=nodes, simulation_assumptions=dict(deadline_min=6)))

        def order(oid, node, weight, priority, ready):
            return dict(order_id=oid, pickup_node='P', destination_node=node,
                        weight_kg=weight, priority=priority, ready_time_min=ready,
                        due_time_min=7, service_time_min=0)

        first = order('A', 'L', 1, 2, 1)
        cfg = settings(dict(enabled=True, count=2), 0)
        with patch('dynamic_dispatch.evaluate', return_value=dict(edges=edges)):
            for strategy in ('dynamic', 'response', 'predictive'):
                with self.subTest(strategy=strategy):
                    p = calculate_dynamic(dict(inputs=copy.deepcopy(data)), cfg, strategy,
                                          replay_orders=[first, order('B', 'H', 5, 1, 1)])
                    event = p['dynamic_events'][1]
                    self.assertEqual(p['evaluation']['delivered'], 2)
                    self.assertEqual(event['vehicle_id'], 'G01')
                    self.assertEqual(event['decision']['moved_order_id'], 'A')
                    self.assertEqual(event['reassigned'], [dict(order_id='A', before='G01', after='G02')])
            p = calculate_dynamic(dict(inputs=copy.deepcopy(data)), cfg, 'dynamic',
                                  replay_orders=[first, order('B', 'H', 5, 1, 2)])
            self.assertEqual(p['dynamic_events'][1]['locked_orders'], ['A'])
            self.assertEqual(p['unassigned_orders'], ['B'])
