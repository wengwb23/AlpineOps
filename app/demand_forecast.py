"""Historical time/area counts, independently sampled demo history, online updates."""
import math
from collections import Counter
from random import Random


def zone_map(nodes):
    left=min(n['display_x'] for n in nodes);right=max(n['display_x'] for n in nodes)
    top=min(n['display_y'] for n in nodes);bottom=max(n['display_y'] for n in nodes)
    width=max(right-left,1)/3;height=max(bottom-top,1)/3
    zones={}
    for n in nodes:
        col=min(2,int((n['display_x']-left)/width));row=min(2,int((n['display_y']-top)/height));key=f'{row+1}-{col+1}'
        z=zones.setdefault(key,dict(id=key,x=left+col*width,y=top+row*height,width=width,height=height,nodes=[]))
        z['nodes'].append(n['id'])
    return zones


def sample_destination(rng,nodes,minute,profile):
    if profile=='uniform':return rng.choice(nodes)['id']
    # Two alternating synthetic hotspots; the learner is never given these weights.
    xs=[n['display_x'] for n in nodes];ys=[n['display_y'] for n in nodes]
    lo,hi=min(xs),max(xs);up,down=min(ys),max(ys)
    phase=int(minute//15)%2;cx=lo+(hi-lo)*(.25 if phase==0 else .75);cy=up+(down-up)*(.3 if phase==0 else .7)
    weights=[.05+math.exp(-(((n['display_x']-cx)/max(1,(hi-lo)*.18))**2+((n['display_y']-cy)/max(1,(down-up)*.18))**2)/2) for n in nodes]
    return rng.choices(nodes,weights=weights,k=1)[0]['id']


ARRIVAL_PROFILES = ('uniform', 'exponential', 'normal', 'clustered', 'custom')


def sample_arrival_gap(rng, config):
    """Draw one integer-minute interarrival time from the configured distribution."""
    low, high = config['min_gap'], config['max_gap']
    mode = config.get('arrival_profile', 'uniform')
    if mode == 'uniform':
        # Retain exact sequences for existing configurations and random seeds.
        return rng.randint(low, high)
    if mode == 'custom':
        rows = config['arrival_weights']
        return rng.choices([row[0] for row in rows], weights=[row[1] for row in rows])[0]
    span = high - low
    if span == 0:
        return low
    if mode == 'clustered':
        width = span // 4
        return rng.randint(low, low + width) if rng.random() < .75 else rng.randint(high - width, high)
    gaps = range(low, high + 1)
    if mode == 'exponential':
        weights = [math.exp(-3 * (gap-low)/span) for gap in gaps]
    elif mode == 'normal':
        center = (low+high)/2
        sigma = max(.5, span/5)
        weights = [math.exp(-.5*((gap-center)/sigma)**2) for gap in gaps]
    else:
        raise ValueError('Unknown arrival distribution')
    return rng.choices(gaps, weights=weights)[0]


def demo_history(nodes,config):
    rng=Random(config['seed']+104729);records=[]
    for day in range(30):
        minute=0
        for _ in range(config['count']):
            minute+=sample_arrival_gap(rng,config)
            node=sample_destination(rng,nodes,minute,config.get('demand_profile','uniform'))
            records.append(dict(day=str(day+1),minute=minute,destination_node=node))
    return records


class DemandForecast:
    """Gamma(shape, rate) counts and fixed-prior Dirichlet locations per bin."""
    def __init__(self,nodes,records,horizon=15,source='模拟历史',prior_orders=1.,prior_minutes=15.,spatial_strength=1.):
        self.zones=zone_map(nodes);self.node_zone={n:k for k,z in self.zones.items() for n in z['nodes']}
        self.prior={k:len(z['nodes'])/len(nodes) for k,z in self.zones.items()}
        self.counts={};self.rates=Counter();self.exposure=Counter();self.seen=0;self.clock=0.
        self.days=len({r['day'] for r in records});self.training_count=len(records);self.horizon=horizon;self.source=source
        self.prior_orders=prior_orders;self.prior_minutes=prior_minutes;self.spatial_strength=spatial_strength
        for r in records:
            b=int(r['minute']//15);z=self.node_zone[r['destination_node']]
            self.rates[b]+=1;self.counts.setdefault(b,Counter())[z]+=1

    def advance(self,minute):
        if not math.isfinite(minute) or minute<self.clock:raise ValueError('在线学习时钟不能倒退')
        for b in range(int(self.clock//15),int(minute//15)+1):
            self.exposure[b]+=max(0,min(minute,(b+1)*15)-max(self.clock,b*15))
        self.clock=minute

    def observe(self,node,minute):
        self.advance(minute);z=self.node_zone[node];b=int(minute//15)
        self.rates[b]+=1;self.counts.setdefault(b,Counter())[z]+=1;self.seen+=1

    def posterior(self,b):
        shape=self.prior_orders+self.rates[b];rate=self.prior_minutes+self.days*15+self.exposure[b]
        alpha={k:self.spatial_strength*self.prior[k]+self.counts.get(b,Counter())[k] for k in self.zones}
        return shape,rate,alpha

    def predict(self,minute):
        self.advance(minute);expected=variance=0.;mass=Counter();end=minute+self.horizon
        for b in range(int(minute//15),int(end//15)+1):
            h=max(0,min(end,(b+1)*15)-max(minute,b*15))
            if not h:continue
            shape,rate,alpha=self.posterior(b);amount=h*shape/rate
            expected+=amount;variance+=amount+h*h*shape/(rate*rate)
            for k in self.zones:mass[k]+=amount*alpha[k]/sum(alpha.values())
        zones=[]
        for k,z in self.zones.items():
            zones.append({key:z[key] for key in ('id','x','y','width','height')}|dict(probability=mass[k]/expected,expected_orders=mass[k],node_ids=z['nodes']))
        return dict(at_min=minute,horizon_min=self.horizon,expected_orders=round(expected,4),count_variance=round(variance,4),history_records=self.training_count,history_days=self.days,observed_orders=self.seen,source=self.source,model_version='bayesian-v2',prior=dict(orders=self.prior_orders,exposure_minutes=self.prior_minutes,spatial_strength=self.spatial_strength),zones=sorted(zones,key=lambda z:-z['probability']))

    def sample_scenarios(self,minute,count=4,seed=271828,max_orders=8):
        # Independent of the actual order generator; shared draws for all actions.
        if minute!=self.clock:raise ValueError('请先推进预测时钟')
        rng=Random(seed+int(round(minute*1000)));end=minute+self.horizon;scenarios=[]
        def poisson(mean):
            result=0
            while mean>0:
                chunk=min(20.,mean);threshold=math.exp(-chunk);product=1.;n=0
                while product>threshold:product*=rng.random();n+=1
                result+=n-1;mean-=chunk
            return result
        for _ in range(count):
            orders=[];total=0
            for b in range(int(minute//15),int(end//15)+1):
                left=max(minute,b*15);right=min(end,(b+1)*15)
                if right<=left:continue
                shape,rate,alpha=self.posterior(b);lam=rng.gammavariate(shape,1/rate)
                n=poisson(lam*(right-left));total+=n
                keys=list(alpha);weights=[rng.gammavariate(alpha[k],1) for k in keys]
                if not sum(weights):weights=[alpha[k] for k in keys]
                # First order statistics of n uniforms avoid materializing huge draws.
                u=0.
                for j in range(min(n,max_orders)):
                    u+=(1-u)*rng.betavariate(1,n-j)
                    zone=rng.choices(keys,weights=weights,k=1)[0]
                    orders.append(dict(at_min=left+u*(right-left),node_id=rng.choice(self.zones[zone]['nodes']),zone_id=zone))
            orders.sort(key=lambda o:o['at_min']);orders=orders[:max_orders]
            scenarios.append(dict(orders=orders,total_orders=total,omitted_orders=total-len(orders)))
        return scenarios

    def score_location(self,snapshot,node):
        zone=self.node_zone[node];p=next(z['probability'] for z in snapshot['zones'] if z['id']==zone)
        return dict(zone=zone,top_zone_hit=snapshot['zones'][0]['id']==zone,log_loss=-math.log(max(p,1e-12)),uniform_log_loss=-math.log(self.prior[zone]))


class AdaptiveDemandForecast(DemandForecast):
    """Rescale the current bin with surprise in the previous completed bin."""

    def intensity_multiplier(self):
        current = int(self.clock // 15)
        if current == 0 or (current - 1) * 15 < self.observation_start:
            return 1.
        previous = current - 1
        expected = 15 * (self.prior_orders + self.historical_counts[previous]) / (
            self.prior_minutes + 15 * self.days)
        observed = self.rates[previous] - self.historical_counts[previous]
        # Shrink the exposure-adjusted ratio toward one before clipping.
        return min(4., max(.25, (observed + 2.) / (expected + 2.)))

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.historical_counts = self.rates.copy()
        self.observation_start = 0.

    def posterior(self, b):
        shape, rate, alpha = super().posterior(b)
        if b == int(self.clock // 15):
            rate /= self.intensity_multiplier()
        return shape, rate, alpha

    def predict(self, minute):
        result = super().predict(minute)
        result['model_version'] = 'bayesian-adaptive-v1'
        result['intensity_multiplier'] = round(self.intensity_multiplier(), 4)
        return result
