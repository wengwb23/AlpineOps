"""Build a new one-file application without replacing the colleague's UI/backend."""
import argparse
import ctypes
import shutil
import struct
import sys
import zlib
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
WORK=Path(__file__).resolve().parent
SOURCE=None
APP=None
DEST=None
MAGIC=b'MEI\x0c\x0b\x0a\x0b\x0e'
COOKIE='!8sIIII64s'
ENTRY='!IIIIBc'


def compile_hook(source):
    dll=ctypes.WinDLL(str(WORK/'python312.dll'))
    dll.Py_SetPath.argtypes=[ctypes.c_wchar_p]
    dll.Py_SetPath(str(WORK/'base_library.zip'))
    dll.Py_Initialize()
    dll.PyRun_SimpleString.argtypes=[ctypes.c_char_p]
    output=WORK/'hook.marshal'
    cmd=f'import marshal; open({str(output)!r},"wb").write(marshal.dumps(compile({source!r},"alpine_algorithm_hook.py","exec")))'
    assert dll.PyRun_SimpleString(cmd.encode())==0
    return output.read_bytes()


def build():
    blob=SOURCE.read_bytes()
    i=blob.rfind(MAGIC)
    _,pkg,toc,sz,version,dllname=struct.unpack_from(COOKIE,blob,i)
    assert version==312 and i+88==len(blob)
    start=i+88-pkg
    entries=[]
    j=start+toc
    while j<start+toc+sz:
        n,o,c,u,flag,typ=struct.unpack_from(ENTRY,blob,j)
        name=blob[j+18:j+n].rstrip(b'\0').decode()
        original=blob[start+o:start+o+c]
        entries.append((name,original,u,flag,typ))
        if name in ('python312.dll','base_library.zip','static\\index.html','static\\forecast-ui.js') or name.startswith('VCRUNTIME'):
            p=WORK/name
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_bytes(zlib.decompress(original) if flag else original)
        j+=n

    additions=[]
    def payload(name,data,typ=b'b'):
        additions.append((name,zlib.compress(data,9),len(data),1,typ))

    for filename in ('demand_forecast.py','recent_forecast.py','task_attributes.py','adp_value.py'):
        payload('alpine_alg\\'+filename,(APP/filename).read_bytes())
    dynamic=(APP/'dynamic_dispatch.py').read_text(encoding='utf8')
    key="        forecast=forecaster.predict(replay_start_min)"
    assert dynamic.count(key)==2
    dynamic=dynamic.replace(key,'''        if forecast_config.get('_uniform_spatial') and forecast_config.get('model')!='recent':
            posterior = forecaster.posterior
            def spatially_uniform(b):
                shape, rate, _ = posterior(b)
                return shape, rate, {z: 1000000*p for z,p in forecaster.prior.items()}
            forecaster.posterior = spatially_uniform
'''+key,1)
    key="            if forecast_config.get('adp_enabled'):"
    dynamic=dynamic.replace(key,'''            if forecast_config.get('model') != 'recent':
                uniform = copy.deepcopy(config)
                uniform['forecast']['_uniform_spatial'] = True
                uniform_plan = calculate_dynamic(copy.deepcopy(reference), uniform, 'predictive',
                    replay_orders=replay_orders, replay_start_min=replay_start_min)
                p['comparison']['uniform_prior'] = uniform_plan['evaluation']
'''+key,1)
    payload('alpine_alg\\dynamic_dispatch.py',dynamic.encode('utf8'))
    for name in ('adp_value.json','adp_deadline.json'):
        payload('alpine_alg\\models\\'+name,(APP/'models'/name).read_bytes())

    html=(WORK/'static/index.html').read_text(encoding='utf8')
    html=html.replace('</body>','  <script src="alpine-algorithms.js"></script>\n</body>')
    payload('static\\index.html',html.encode('utf8'))
    payload('static\\alpine-algorithms.js',(WORK/'alpine-algorithms.js').read_bytes())
    forecast_js=(WORK/'static/forecast-ui.js').read_text(encoding='utf8')
    forecast_js=forecast_js.replace(
        "const rows=JSON.parse(await file.text());",
        "const packet=JSON.parse(await file.text()), rows=Array.isArray(packet)?packet:packet?.records;")
    forecast_js=forecast_js.replace(
        "c.history=rows;c.history_source='upload';",
        """+"""""+"""const days=Array.isArray(packet)?null:packet.observed_days??null;
if(days!==null&&(!Array.isArray(days)||days.length>1000||days.some(d=>typeof d!=='string'||!d.trim())||rows.some(r=>!days.includes(r.day))))throw new Error('覆盖日期必须包含全部历史订单日期');
const semantics=Array.isArray(packet)?'task_accept':packet.time_semantics??'task_accept';
if(!['task_accept','request_created','synthetic'].includes(semantics))throw new Error('时间语义无效');
c.history=rows;c.observed_days=days;c.time_semantics=semantics;c.history_source='upload';"""+ """""+""")
    forecast_js=forecast_js.replace("stPlan()?.strategy==='predictive'&&d?", "stPlan()?.strategy==='predictive'&&Number.isFinite(d?.forecast_delay_change_min)?")
    payload('static\\forecast-ui.js',forecast_js.encode('utf8'))

    hook=compile_hook((WORK/'runtime_hook.py').read_text(encoding='utf8'))
    replacements={e[0] for e in additions}
    entries=[e for e in entries if e[0] not in replacements]
    pos=next(index for index,e in enumerate(entries) if e[0]=='desktop')
    entries.insert(pos,('alpine_algorithm_hook',zlib.compress(hook,9),len(hook),1,b's'))
    entries.extend(additions)
    data=bytearray()
    table=bytearray()
    for name,payload_data,original,flag,typ in entries:
        name=name.encode()+b'\0'
        length=(18+len(name)+15)//16*16
        table.extend(struct.pack(ENTRY,length,len(data),len(payload_data),original,flag,typ))
        table.extend(name.ljust(length-18,b'\0'))
        data.extend(payload_data)
    DEST.mkdir(exist_ok=True)
    for filename in ('快速上手.md','THIRD_PARTY_NOTICES.txt'):
        if (SOURCE.parent/filename).exists():
            shutil.copy2(SOURCE.parent/filename,DEST/filename)
    if (SOURCE.parent/'示例地图').exists():
        shutil.copytree(SOURCE.parent/'示例地图',DEST/'示例地图',dirs_exist_ok=True)
    output=DEST/'AlpineOps-Studio.exe'
    output.write_bytes(blob[:start]+data+table+struct.pack(COOKIE,MAGIC,len(data)+len(table)+88,len(data),len(table),version,dllname))
    print(output,output.stat().st_size)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--algorithm',type=Path,default=ROOT/'outputs/AlpineOps-Studio/app')
    parser.add_argument('--output',type=Path,default=ROOT/'outputs/AlpineOps-UI-Algorithm-Merged')
    args=parser.parse_args()
    SOURCE,APP,DEST=args.source.resolve(),args.algorithm.resolve(),args.output.resolve()
    if SOURCE.parent==DEST:
        parser.error('输出请使用独立文件夹，避免覆盖原版')
    build()
