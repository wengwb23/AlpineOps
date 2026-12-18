import unittest
from test_snowline import model, tiny
import snowline

class VisualTraceTest(unittest.TestCase):
    def test_trace_is_monotone_and_matches_final(self):
        p=snowline.calculate_plan(model(),120)
        trace=p['optimization_trace']
        self.assertEqual(trace[0]['iteration'],0)
        self.assertEqual(trace[-1]['iteration'],p['completed_iterations'])
        self.assertTrue(all(a['score']>=b['score'] for a,b in zip(trace,trace[1:])))
        self.assertEqual(trace[-1]['vehicles'],p['vehicles'])
        self.assertEqual(p,snowline.calculate_plan(model(),120))

    def test_service_wait_is_not_in_travel_leg(self):
        p=snowline.calculate_plan(model(tiny()),0)
        r=p['vehicles'][0]
        self.assertEqual(r['legs'][0]['departure_min'],0)
        self.assertEqual(r['legs'][0]['arrival_min'],1)
        self.assertEqual(r['stops'][0]['service_start_min'],10)
        self.assertEqual(r['stops'][0]['finish_min'],15)
        self.assertEqual(len(p['optimization_trace']),1)

if __name__=='__main__':unittest.main()
