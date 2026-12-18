const fs=require('fs'),path=require('path');
let source=fs.readFileSync(path.join(__dirname,'test_frontend_forecast.cjs'),'utf8');
source=source.replace("'forecast-ui.js']","'forecast-ui.js','adp-ui.js','recent-ui.js']");
source=source.replace(" console.log('Forecast frontend:",`
 assert.equal(body.dynamic.forecast.model,'recent');
 assert.equal(body.dynamic.forecast.recent_window,28);
 assert.equal(body.dynamic.forecast.adp_enabled,false);
 assert.equal(run('vxRoot().forecast.initial.model_version'),'recent-batch-v1');
 assert(result.forecast.target.includes('模拟新增任务'));
 console.log('Recent forecast: demo configuration, snapshot, playback and export target passed.');
 console.log('Forecast frontend:`);
new Function('require','__dirname','process',source)(require,__dirname,process);
