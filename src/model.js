// Growth model: turns daily rain (mm) and mean temperature (°C) into a 0–100 "fruiting chance" score.
// Mushrooms fruit ~3–16 days after soaking rain when temperatures suit the species; frost shuts them down.
const MODEL={
  // temperature window per species: [too cold, ideal low, ideal high, too warm] for 7-day mean temp
  win:{kantarell:[7,12,19,24],karljohan:[6,10,17,23],tratt:[0,4,11,16],trumpet:[6,10,17,22]},
  // relative season curve (Jan..Dec) from all-time Swedish sightings
  season:{kantarell:[51,6,2,2,8,321,1751,3267,3774,1365,370,111],karljohan:[4,0,0,1,4,52,791,3375,5156,1405,89,3],tratt:[63,6,6,2,4,2,46,793,3019,2134,659,108],trumpet:[2,0,2,1,2,0,22,409,1235,458,60,7]},
  tri(t,[a,b,c,d]){return t<=a||t>=d?0:t<b?(t-a)/(b-a):t<=c?1:(d-t)/(d-c)},
  seasonAt(sp,date){ // smooth monthly curve, value 0..1 at a given date
    const m=MODEL.season[sp],mx=Math.max(...m),dm=date.getMonth(),f=(date.getDate()-1)/30;
    const a=m[dm]/mx,b=m[(dm+(f<.5?11:1))%12]/mx,w=Math.abs(f-.5);
    return a*(1-w)+b*w;
  },
  // rain, temp: arrays of daily values; i: index of the day to score; date: Date of day i
  score(sp,rain,temp,i,date){
    if(sp==="hjortron")return null;
    let r=0,n=0;for(let k=i-16;k<=i-3;k++)if(k>=0&&rain[k]!=null){r+=rain[k];n++}
    if(n<7)return null;
    r*=14/n;
    const wet=1-Math.exp(-r/28);
    let t=0,c=0,frost=0;for(let k=Math.max(0,i-6);k<=i;k++)if(temp[k]!=null){t+=temp[k];c++;if(temp[k]<0.5)frost++}
    if(!c)return null;
    const tf=MODEL.tri(t/c,MODEL.win[sp]);
    const fr=sp==="tratt"?Math.pow(.85,frost):Math.pow(.6,frost);
    const se=MODEL.seasonAt(sp,date);
    return Math.round(100*wet*tf*fr*(.25+.75*se));
  },
  rain14(rain,i){let r=0;for(let k=Math.max(0,i-16);k<=i-3;k++)r+=rain[k]||0;return r},
  t7(temp,i){let t=0,c=0;for(let k=Math.max(0,i-6);k<=i;k++)if(temp[k]!=null){t+=temp[k];c++}return c?t/c:null},
  // cloudberry: ripeness from temperature sum above 5°C since 1 June (needs June data)
  ripe(gdd){return gdd<380?0:gdd<480?(gdd-380)/100:gdd<650?1:gdd<800?(800-gdd)/150:0}
};
export default MODEL;
