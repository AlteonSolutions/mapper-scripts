import json,os,subprocess,wave,numpy as np
N=json.load(open('narr.json')); end=N['end']; sr=48000; out=np.zeros(int(end*sr)+sr,dtype=np.float64); last=-1
drafts=[]
for cid,t,d in N['n']:
    f=f'vo/draft/{cid}.flac'      # a stand-in while the script is still changing (draft.py)
    if os.path.exists(f): drafts.append(cid)
    else: f=f'vo/{cid}.flac'
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','1','-ar',str(sr),'-'],capture_output=True,check=True).stdout,dtype=np.int16)/32768; i=int(t*sr)
    assert t>=last,(cid,'overlaps the clip before it'); last=t+len(x)/sr; assert last<=end; out[i:i+len(x)]+=x
out=out[:int(end*sr)]; w=wave.open('narration_raw.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((out*32767).astype(np.int16).tobytes()); w.close(); print(len(N['n']),'clips placed, no overlaps',end)
if drafts: print('NOT FINAL - draft voice in',', '.join(drafts))
