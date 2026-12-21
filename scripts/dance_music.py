"""Render MotionSport's three original instrumental scores. Run from repo root with NumPy and ffmpeg."""
import json,subprocess
import numpy as np
rng=np.random.default_rng(42)
sr=44100
for n,s in enumerate(json.load(open('src/dance/score.json'))['songs']):
    beat=60/s['bpm']
    mix=np.zeros((round(s['beats']*sr*beat),2))
    def play(b,length,g,kind,m=60,pan=0):
        i=round(b*beat*sr)
        t=np.arange(min(round(length*beat*sr),len(mix)-i))/sr
        phase=2*np.pi*440*2**((m-69)/12)*t
        noise=rng.standard_normal(len(t))
        if kind=='kick': y=np.sin(2*np.pi*(49*t+2.6*(1-np.exp(-58*t))))*np.exp(-11*t)
        elif kind=='hat': y=np.diff(noise,prepend=0)*np.exp(-65*t)
        elif kind=='clap': y=(noise*.6+np.sin(t*1210)*.35)*np.exp(-21*t)
        elif kind=='pad': y=(np.sin(phase)+np.sin(phase*1.004))*.5*np.minimum(1,t*6)*np.exp(-.6*t)
        elif kind=='bass': y=np.tanh(np.sin(phase)*1.6+.32*np.sin(phase*2))*np.exp(-3*t)
        else: y=(np.sin(phase+(n+.6)*np.sin(phase*(n+1))*np.exp(-11*t))+.22*np.sin(phase*2.005))*np.exp(-5*t)
        y*=g*np.minimum(1,t*500)*np.clip((len(t)/sr-t)*60,0,1)
        mix[i:i+len(t)]+=y[:,None]*[1-pan,1+pan]
    roots=[[48,43,45,41],[45,41,48,43],[38,46,41,48]][n]
    motifs=[[0,4,7,9,7,4,2,4],[12,7,3,7,10,7,3,0],[0,7,12,15,12,7,10,7]][n]
    for b in range(4): play(b,.3,.28,'bell',72 if b<3 else 84)
    for bar in range(24):
        hook=bar%8>=6 or bar>=20
        b=4+bar*4
        root=roots[bar%4]
        third=3 if root in (45,38) else 4
        for j,k in enumerate([0,third,7,14 if hook else 12]):play(b,4,.109,'pad',root+12+k,(j-1.5)*.34)
        for j in range(4):
            if n or j in (0,2) or hook: play(b+j,.75,.66,'kick')
            if j%2:play(b+j,.5,.38,'clap')
            play(b+j+.5,.25,.115,'hat',pan=.26)
            if hook:play(b+j+.75,.2,.08,'hat',pan=-.3)
            play(b+j+(.25 if n==1 else 0),.75,.4,'bass',root-12+(7 if j==3 else 0))
        for j in range(8):
            if j in ([1,3,6] if not hook else [3]): continue
            note=motifs[(j+2*(bar%2))%8]
            if note%12 in (3,4):note=note//12*12+third
            pitch=root+12+note+12*hook
            play(b+j/2,.67,.26,'bell',pitch,-.08)
            play(b+j/2+.375,.48,.07,'bell',pitch,.5)
    mix[-sr//2:]*=np.linspace(1,0,sr//2)[:,None]
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(sr),'-ac','2','-i','-','-b:a','160k','public/dance/'+s['id']+'.mp3'],input=(.93*np.tanh(mix)).astype('<f4').tobytes(),check=True)
