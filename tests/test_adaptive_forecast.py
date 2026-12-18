import unittest

from test_snowline import backend
from demand_forecast import AdaptiveDemandForecast


class AdaptiveForecastTest(unittest.TestCase):
    def forecast(self):
        nodes=[dict(id='H',display_x=0,display_y=0)]
        history=[dict(day=str(d),minute=t,destination_node='H')
                 for d in range(10) for t in (4,19)]
        return AdaptiveDemandForecast(nodes,history)

    def test_completed_coverage_and_observed_event_counts(self):
        surge=self.forecast()
        for minute in (1,2,3,4,5):
            surge.observe('H',minute)
        self.assertGreater(surge.predict(15)['intensity_multiplier'], 1)
        self.assertLess(self.forecast().predict(15)['intensity_multiplier'], 1)

        partial=self.forecast()
        partial.observation_start=6
        self.assertEqual(partial.predict(15)['intensity_multiplier'],1)
