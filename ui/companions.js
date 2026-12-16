// Hand-drawn vector layers. Local IDs let the dock, chooser and scene animate independently.
const kinds=['dragon','fish','fox']
const frames=['blue',...kinds,'off']
const key='coyde.companions.v1'
const t=(zh,en)=>document.documentElement.lang.startsWith('en')?en:zh
const label=id=>({
  dragon:t('GPT 龙娘','GPT Dragon'), fish:t('DeepSeek 鲸娘','DeepSeek Whale'), fox:t('GLM 狐娘','GLM Fox')
})[id]
const fullName=id=>({
  dragon:t('GPT 银白龙娘','GPT Silver Dragon'), fish:t('DeepSeek 鲸鱼女仆','DeepSeek Whale Maid'), fox:t('GLM 黑白狐娘','GLM Moon Fox')
})[id]
const frameName=id=>({
  blue:t('星轨','Orbit'), dragon:t('紫晶','Iris'), fish:t('潮汐','Tide'), fox:t('月影','Luna'), off:t('无边框','Off')
})[id]
const paths={
  dismiss:'M6 6l12 12M18 6 6 18', less:'M5 12h14', more:'M5 12h14M12 5v14',
  check:'m5 12 5 5L20 7', arrow:'m9 5 7 7-7 7',
  heart:'M20 5.7a5 5 0 0 0-7.1 0l-.9 1-.9-1a5 5 0 0 0-7.1 7.1l8 7.6 8-7.6a5 5 0 0 0 0-7.1Z',
  frame:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M7 8h10v8H7Z',
  spark:'m10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm9 11 .9 3 3.1 1-3.1 1-.9 3-1-3-3-1 3-1Z',
  pause:'M8 5v14M16 5v14',play:'M7 4v16l13-8Z'
}
const icon=(name,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`

function gradients(prefix,colors){
  return Object.entries(colors).map(([name,list])=>`<linearGradient id="${prefix}-${name}" x1=".26" y1="0" x2=".64" y2="1">
    ${list.map((c,i)=>`<stop offset="${i/(list.length-1)}" stop-color="${c}"/>`).join('')}
  </linearGradient>`).join('')
}
// Every layer uses a common 240 × 210 coordinate system. The eyes and expression
// stay aligned while ears, hair, skirt, hands and tails follow their own motion.
const palette={
  dragon:{
    coat:['#fffef9','#f0efff','#c5c0e5'],strand:['#e5e7fb','#eee8ff','#a8a3d7'],iris:['#4c3d8a','#9975e6','#ffe3fb'],
    fabric:['#fdfcff','#ebe9fc','#cec8ef'],accent:['#d1b5ff','#8462ca'],trim:['#f8fbff','#a39dc7'],line:'#746997',lash:'#504370'
  },
  fish:{
    coat:['#4385ce','#2453a2','#1c3268'],strand:['#203c79','#223c78','#4c8bcd'],iris:['#123b7e','#0d96d8','#88fff0'],
    fabric:['#508bd7','#284e96','#122e66'],accent:['#89fff4','#0da8d3'],trim:['#ffffff','#c1dafa'],line:'#182e61',lash:'#192b55'
  },
  fox:{
    coat:['#484d70','#262942','#151933'],strand:['#171932','#313154','#6877bc'],iris:['#3e336b','#7257cc','#e6c6ff'],
    fabric:['#4a4a62','#242434','#15162c'],accent:['#7ff5ff','#0798b8'],trim:['#fffefc','#cbcbe5'],line:'#171629',lash:'#2c1d39'
  }
}
const bow=(x,y,size,color,outline)=>`<g transform="translate(${x} ${y}) scale(${size})" fill="${color}" stroke="${outline}" stroke-width="1.9">
  <path d="M0 1c-3 7-6 14-12 18l-1-6-5-1L-5-3M2 2l7 17 3-6 6 1L5-2"/>
  <path d="M0-2c-14-12-17-8-16 2s3 12 16 2c10 9 16 7 16-2s-2-13-16-2Z"/>
  <path d="m-9-1 6 1m12-1L3 0" stroke-width="1.4" fill="none"/><rect x="-3" y="-4" width="6" height="9" rx="3"/>
</g>`
function gem(x,y,size,fill,stroke){
  return `<g transform="translate(${x} ${y}) scale(${size})">
    <path d="M0-9 7 0 0 9-7 0Z" stroke="${stroke}" stroke-width="1.6" fill="${fill}"/>
    <path d="M0-8 1-1-6 0Z" fill="#fff" opacity=".8" stroke="none"/>
    <path d="M1-1 6 0 0 8Z" fill="#4d3191" opacity=".33" stroke="none"/>
  </g>`
}
function face(id,p){
  const {lash}=palette[id]
  const shape=id==='fish'?.93:id==='fox'?.95:1
  const mouth={
    dragon:`<path d="M113 117q7 6 14-.5" stroke-width="1.9" stroke="#aa595e" fill="none"/><path d="M122 119l3 3 1-5" fill="white" stroke="#aa595e" stroke-width=".9"/>`,
    fish:`<path d="M115 119q-1-6 5-6 6 0 5 6c-1 5-9 5-10 0Z" fill="#a94553" stroke="#8b3d53" stroke-width="1.5"/><path d="M117 120q3-5 7-1-3 5-7 1Z" fill="#ffaaa1" stroke="none"/>`,
    fox:`<path d="M111 115q9 4 18 0c-2 12-16 12-18 0Z" stroke="#9d4c54" stroke-width="1.5" fill="#b54658"/><path d="M113 116l4 1-2 3Zm14 0-4 1 2 3" fill="#fff" stroke="none"/><path d="M115 121q5-5 10 0-4 6-10 0" fill="#ffb1a5" stroke="none"/>`
  }
  return `<path d="M66 82c0-32 27-36 54-36s53 4 54 36c3 35-17 50-54 50s-57-15-54-50Z" fill="${p('skin')}" stroke="#95596d" stroke-width="1.9"/>
    <path d="M72 94Q74 63 99 68l35-5q22-1 35 27L163 68 146 46H94L72 62Z" fill="#edada0" stroke="none" opacity=".33"/>
    ${[94,146].map((x,i)=>`<g transform="translate(${x} 96) scale(${i?-1:1} ${shape})">
      <path d="M-12-19Q-4-25 8-21" fill="none" stroke="${lash}" opacity=".8" stroke-width="1.9"/>
      <g class="cyp-eye" stroke="none">
        <path d="M-15-1c0-18 28-21 30 1 2 16-27 23-30-1Z" fill="#fffefa"/>
        <ellipse cx=".6" cy="-.1" rx="11.35" ry="13.8" fill="${p('iris')}"/>
        <path d="M-10-4q2-13 12-10 7 1 9 10Q0-7-10-4Z" fill="${lash}" opacity=".5"/>
        <ellipse cx="1" cy="-2.5" rx="4.25" ry="8.1" fill="${lash}"/>
        <path d="M-6 8q5 5 13 .2" stroke="#fff8d5" fill="none" stroke-width="1.6" opacity=".85"/>
        <path d="M-15 5q-4-4-4-10l-4-5q5 1 7-1l-2-4q5 3 9 1c7-5 22-2 24 10C9-13-7-15-13-6q-2 4-2 11Z" fill="${lash}"/>
        <path d="M-16-.5q-2 1-4-2M-12 9q2 2 5 3" fill="none" stroke="${lash}" stroke-width="1.4"/>
        <g transform="scale(${i?-1:1} 1)" fill="white">
          <circle cx="-4.1" cy="-7" r="4.1"/><circle cx="1.8" cy="-8.7" r="1.5"/>
          <path d="M5 1 6.2 4 9 5 6.2 6 5 9 4 6 1 5l3-1Z"/>
          <circle cx="-6.2" cy="5" r="1.5"/>
        </g>
      </g>
      <path class="cyp-glad" d="M-15 0q0-2-4-5l5 2Q0-14 12 0" stroke="${lash}" stroke-width="3.4" fill="none"/>
      <ellipse cx="-8" cy="16" rx="11" ry="4.8" fill="${p('blush')}" opacity=".65" stroke="none"/>
      <path d="m-14 17 1.5-2.5M-10 17l1.5-2.5M-6 17l1.5-2.5" fill="none" stroke="#f68a8b" stroke-width="1.15"/>
    </g>`).join('')}
    <path d="m119 108 1.4.3" stroke="#ecad92" stroke-width="1.4"/>
    ${mouth[id]}`
}
function dress(id,p){
  const {line}=palette[id]
  return `<g stroke="${line}" stroke-width="2.05" fill="${p('fabric')}">
    <path d="M97 174h16l-2 19H99Zm31 0h16l-2 19h-12Z" fill="${p('lace')}"/>
    <path d="M96 190q6 0 16-.5l-1 9q-2 6-18 2-6-5 3-10.5Zm49 0-16-.5 1 9q2 6 18 2 6-5-3-10.5Z"/>
    <path d="M95 196q4-3 7-2m35 0q5-1 8 2" stroke="#fff" opacity=".7" stroke-width="1.7" fill="none"/>
    <path d="M91 144c-6-10 8-18 13-18h31q19 1 14 18l-13 4-34 1Z"/>
    <path d="M97 135q6 10 5 18l-12 16h58l-10-16q-2-11 5-19" fill="${p('lace')}"/>
    <path d="m98 152 44-.5q12 6 23 21-5 4-12 4-3 6-12 4-9 6-20 3-7 3-17-1-9 1-15-5-8 1-14-6 12-13 23-20Z" fill="${p('lace')}"/>
    <path d="M101 147h38l1 7q8 1 20 15-14 10-27 7-16 6-28 .5-7 3-25-7.5 8-11 20-15Z"/>
    <path d="M103 153l-6 14m12-9-4 15m31-20 8 15m-15-10 4 16" fill="none" stroke="${line}" opacity=".52" stroke-width="1.7"/>
    ${id==='fish'?`<path d="M103 154h34q1 5 14 14-5 6-10 4-2 5-10 2-7 5-13 2-7 4-11 0-9 2-11-4-4 0-7-4 9-5 14-14Z" fill="${p('lace')}"/>`:''}
    <path d="M101 152h38" stroke="${id==='dragon'?'#ad91dd':'#f3c785'}" stroke-width="1.9"/>
    ${id==='fox'?gem(120,152,.76,p('accent'),'#faead0'):''}
    ${bow(120,135,.77,id==='dragon'?p('accent'):p('fabric'),line)}
    ${gem(120,135,.41,id==='fox'?p('accent'):p('gold'),'#fff8dc')}
  </g>`
}
function arms(id,p){
  const {line}=palette[id]
  const raised=id==='dragon'||id==='fox'
  const sleeve=id==='fox'?p('lace'):p('fabric')
  const side=dir=>`<g transform="${dir==='right'?'translate(240 0) scale(-1 1)':''}">
    <g class="${dir==='left'?'cyp-wing':'cyp-fin'}" stroke-width="1.95">
      <path d="M82 145q-9 0-12 4l-5 1q-2 3 3 4-1 5 5 4 7 0 14-7Z" stroke="#995969" fill="${p('skin')}"/>
      <path d="M99 133q-8-6-14 0t-8 11l6 10q8 2 18-10Z" stroke="${line}" fill="${sleeve}"/>
      <path d="M79 140c-7 0-7 6-4 8-4 6 2 9 6 8q0 4 6 0Z" fill="${p('lace')}" stroke="${line}"/>
    </g>
  </g>`
  return raised?`${side('right')}
    <g class="cyp-wing" stroke-width="1.9">
      <path d="M91 133q-14-8-16 6c-4 6 1 16 9 15q13 0 15-11Z" fill="${sleeve}" stroke="${line}"/>
      <path d="${id==='dragon'?'M72 130q-10-9-7-12 2-2 5 1-6-9-2-10 3-1 6 7-1-11 3-10 2 0 3 9 4-6 6-3 1 2-2 8 7-4 7 0l-5 11Z':'M74 132q-7-9-1-12 2-6 7-3 7-3 9 2 4 2 1 7l-6 7Z'}" fill="${p('skin')}" stroke="#995969"/>
      <path d="M72 131q-5 5 2 7 4 5 10 1 6 2 7-5l-3-5q-9 5-16-1Z" fill="${p('lace')}" stroke="${line}"/>
    </g>`:side('left')+side('right')
}
function fringe(id,p){
  const {line}=palette[id]
  const locks={
    dragon:'M72 98Q57 78 64 58q11-31 48-32c29-5 67 8 66 48l-4 25c-4-16-15-18-21-39 0 6-1 11 3 18-7 0-22-11-26-23-2 9 4 16 12 20-8 1-12 0-19-5 1 5 5 12 8 14-18-1-32-21-32-32-3 12-8 21-20 25l6-13q-9 7-13 34Z',
    fish:'M70 95Q46 39 96 29c26-8 57-3 67 10 15 19 18 31 10 59-8-17-15-21-18-42-2 15-15 22-20 22 6-6 8-14 6-21-5 10-12 27-35 27q12-10 15-30-10 17-18 21l-4 3 1-8-12 8 4-16q-12 12-22 33Z',
    fox:'M70 96Q52 62 78 42q28-23 68-10c22 10 40 36 28 61-4-11-15-27-23-33q-5 13-12 18l1-9q-9 6-6 16-12 0-20-10l3 8q-17-6-20-24-4 9-12 15l1-9q-6 11-16 31Z'
  }
  const shine={
    dragon:'M72 58Q79 34 111 32q-14 4-23 16l1-7-8 11 2-8ZM130 31q26 2 37 22l-12-11 2 6-9-10 1 5Z',
    fish:'M77 56Q85 39 112 34L99 46l-1-5-11 14 2-8Zm53-20 11 10 1-6 13 13-2-8 10 9q-11-17-33-18Z',
    fox:'M69 65q4-8 19-12l-3 7-9 8 3-7Zm83-9q12 1 17 11l-9-4 2 5Z'
  }
  return `<g fill="${p('coat')}" stroke="${line}" stroke-width="2.1">
    <path d="${locks[id]}"/>
    <path d="M103 34Q82 40 77 67m56-34q23 4 31 32M94 45q7-9 16-10" stroke="${line}" opacity=".46" stroke-width="1.4" fill="none"/>
    <path d="${shine[id]}" fill="${id==='dragon'?'#fff':'#accdff'}" opacity="${id==='dragon'?'.96':'.45'}" stroke="none"/>
  </g>`
}

function hairBack(id,p){
  const {line}=palette[id]
  const shapes={
    dragon:'M60 80Q58 26 116 25c43-3 67 21 65 55q-1 49 13 69l-2-20q29 40 4 51l12-17c-19 20-44 27-83 18l-42 3q-34 0-44-21l13 7q-12-16-10-38l7 22q7-22 11-74Z',
    fish:'M57 87q-4-64 65-64c56 1 58 40 62 64 2 35 19 18 19 11q10 14-7 23 18 6 8 22c-3 6-11 6-16 0q10 23 28 6-8 31-37 16l7 11c-34-3-45 4-66-2-26 7-42-2-61 4q5-6 6-14c-10 7-30 4-35-8q13 4 18-8-15 2-13-10 3 5 9 0c-1-7-17-19-10-32q7 24 23-19Z',
    fox:'M54 96q-4-71 64-75c41 2 64 23 65 68-1 14 5 21 9 30 3 10-2 20-10 21q12 18 25-2c4 18-16 23-22 20l5 9q-13 4-20-2c-8 16-40 1-52 9-22-5-40 8-56-8l8 12q-16-1-22-12c-5 3-15 1-20-9q11 6 19-2-25-4-14-21 3 16 12 6-7-4-6-12 12 6 15-32Z'
  }
  return `<g stroke="${line}" stroke-width="2.4" fill="${p('strand')}">
    <path d="${shapes[id]}"/>
    <path d="M67 85q-8 37 1 48-14 11-9 22 6 9 14 3-9 0-8-9 7 8 18-1l-3-22 12-17Zm111 1c-2 41 15 49 4 61 0 10 9 13 12 7-4 14-17 11-20 4-19 7-27-6-25-17l4-37Z" fill="${p('coat')}" stroke-width="1.55"/>
    <path d="M54 162q8 10 21 6m106-6q-18 11-26 7" fill="none" stroke="${line}" opacity=".82"/>
  </g>`
}
function sideLocks(id,p){
  const {line}=palette[id]
  const strand={
    dragon:'M74 55C57 70 64 92 60 107c-4 17-1 37-14 42 10-1 18-8 21-18q-1 14-5 23c19-16 13-36 10-50q1 7 10 9C72 100 69 77 79 63',
    fish:'M75 50c-16 19-20 42-12 61q-6 7-11 2-1 8 14 17-8 15-16 4 0 17 21 8c11-6 6-17 1-25l8 4c-4-7-6-14-5-23q1 9 8 11c-11-25-8-38-3-49',
    fox:'M74 54c-17 15-19 38-12 49-3 4-8 22-6 30q-3 7-11 4 1 12 15 7 10-3 7-17l5-10q1 20 12 13c-10-7-5-15-12-27q5 6 11 5c-11-17-9-31-3-44'
  }
  return [false,true].map(flip=>`<g transform="${flip?'translate(240 0) scale(-1 1)':''}">
    <g class="cyp-lock" stroke="${line}" stroke-width="1.9" fill="${p('coat')}">
      <path d="${strand[id]}"/>
      <path d="M68 69q-8 11-3 33-1-18 3-19l-2 5q0-7 3-16Z" fill="white" opacity="${id==='dragon'?'.94':'.35'}" stroke="none"/>
    </g>
  </g>`).join('')
}
function dragonParts(p){
  const line=palette.dragon.line
  const split=side=>`<g transform="${side?'translate(240 0) scale(-1 1)':''}">
    <path d="M65 85 36 75q5 20 27 25l7-4Z" fill="${p('skin')}" stroke="#a26076" stroke-width="1.9"/>
    <path d="M60 89q-9-5-16-8 5 9 16 12Z" fill="#ebb0ae" stroke="none"/>
    <path d="M83 42C68 40 53 30 58 9 44 19 36 50 66 64Z" fill="${p('horn')}" stroke="${line}" stroke-width="2.4"/>
    <path d="M48 24q6 0 9-4M46 34q6-2 12-8M48 45q10-6 14-12M53 54q11-6 15-17M61 60q12-8 14-19" stroke="#a294c7" stroke-width="1.6" fill="none"/>
    <path d="M50 24q-8 20 12 31" stroke="white" fill="none" stroke-width="2.2" opacity=".68"/>
  </g>`
  return {
    tail:`<g class="cyp-tail" stroke="${line}" stroke-width="2.1">
      <path d="M109 180q-96 23-84-48c3-16 18-20 24-15l-7 4 1 9c-29 41 38 31 48 23Z" fill="${p('strand')}"/>
      <path d="M32 148q0 18 23 26m-17-32-9-3m9 19 9-6m-2 12 8-7" fill="none" stroke="#b0abd9" stroke-width="1.7"/>
      ${gem(37,113,1.7,p('accent'),'#7863b1')}
    </g>`,
    ears:`<g class="cyp-ear">${split(false)}${split(true)}</g>`,
    head:`<path d="M112 30Q103 9 137 8q12 0 9 10-1-10-18-5-13 6-14 15" stroke="${line}" stroke-width="1.7" fill="${p('coat')}"/>
      <path d="M117 32q-10 17 5 36m3-31q-4 6 1 20" fill="none" stroke="#b5add0" stroke-width="1.5"/>
      <g class="cyp-lock">
        <path d="M175 62q17 21 9 46m-9-43-2 41" fill="none" stroke="#786694" stroke-width="1.65"/>
        ${gem(184,89,1,p('accent'),'#7956b3')}
        <path d="M182 100q5 0 6 13h-9Z" fill="${p('trim')}" stroke="${line}" stroke-width="1.1"/>
        ${gem(173,76,.64,p('accent'),'#7862ad')}
      </g>
      <g transform="translate(171 56)" fill="none">
        ${Array.from({length:6},(_,i)=>`<ellipse rx="5.1" ry="10.8" cy="-6.2" transform="rotate(${i*60})" stroke="#80769e" stroke-width="4.8"/>`).join('')}
        ${Array.from({length:6},(_,i)=>`<ellipse rx="5.1" ry="10.8" cy="-6.2" transform="rotate(${i*60})" stroke="${p('trim')}" stroke-width="2.6"/>`).join('')}
        ${gem(0,0,.9,p('accent'),'#8d73bd')}
      </g>`
  }
}

function whaleParts(p){
  const line=palette.fish.line
  const ear=flip=>`<g transform="${flip?'translate(240 0) scale(-1 1)':''}">
    <path d="M66 63Q38 58 17 53c11 20 22 27 42 29Z" stroke="${line}" stroke-width="2.3" fill="${p('coat')}"/>
    <path d="M20 55q11 15 20 14l-2 3q12 1 22 0l-3 11q-7 3-9 0c-5 3-10-1-11-4q-6 2-8-6-8-1-9-18Z" fill="${p('lace')}" stroke="${line}" stroke-width="1.5"/>
    <path d="M33 60q8 6 13 5" stroke="#75ade3" fill="none" stroke-width="2"/>
  </g>`
  return {
    tail:`<g class="cyp-tail" stroke="${line}" stroke-width="2.6" fill="${p('fabric')}">
      <path d="M107 174C62 203 3 180 24 126 9 123 1 106 4 92q19 5 24 21 6-18 24-20c-3 18-9 27-21 32-15 41 24 47 53 32Z"/>
      <path d="M8 99q7 2 13 14m4 41q3 23 24 25" stroke="#99d5ff" opacity=".64" stroke-width="2.4" fill="none"/>
    </g>`,
    ears:`<g class="cyp-ear">${ear(false)}${ear(true)}</g>`,
    head:`<path d="M62 63q-14-2-8-13-2-9 7-12-4-14 12-13-1-13 16-10 3-13 20-6 11-11 22-1 16-6 22 6 16-2 16 11 15 1 12 13 10 4 7 13 6 10-9 12-12-35-60-36Q77 28 62 63Z" fill="${p('lace')}" stroke="${line}" stroke-width="2.1"/>
      <path d="M62 40q6 1 9 6m3-19 6 9m9-20 4 14m17-19 1 13m20-14-1 14m21-8-5 14m21-5-7 12m20 2-9 7" fill="none" stroke="#9ab3db" stroke-width="2.3"/>
      <path d="M62 59Q77 26 120 24q44 0 59 36" stroke="#284789" fill="none" stroke-width="3.6"/>
      <path d="M63 60Q80 27 120 26q43 0 58 34" stroke="white" stroke-width="2.5" fill="none"/>
      ${bow(59,65,.91,p('accent'),line)}${bow(181,65,.91,p('accent'),line)}
      <path d="M111 34Q105 53 98 63m28-33q8 10 2 28" stroke="#9fd0ff" stroke-width="1.8" opacity=".6" fill="none"/>
      <g class="cyp-bubbles" stroke="#309ddd" stroke-width="1.8" fill="#e4ffff">
        <circle cx="199" cy="35" r="5.8"/><circle cx="213" cy="18" r="3"/><circle cx="203" cy="17" r="2.4"/>
      </g>`
  }
}
function foxParts(p){
  const line=palette.fox.line
  const ear=flip=>`<g transform="${flip?'translate(240 0) scale(-1 1)':''}">
    <path d="M55 70Q38 49 49 4q28 6 48 37Z" fill="${p('coat')}" stroke="${line}" stroke-width="2.7"/>
    <path d="M51 47q-4-10 2-34 11 4 27 19Z" fill="#ac849a" stroke="${line}" stroke-width="1.8"/>
    <path d="M60 61q-9-6-12-14l6 1q-2-9-1-15l6 2 1-11 8 9 3-5 12 13Z" fill="${p('lace')}" stroke="${line}" stroke-width="1.4"/>
  </g>`
  return {
    tail:`<g class="cyp-tail" stroke="${line}" stroke-width="2.6" fill="${p('coat')}">
      <path d="M142 154c22-12 46-4 63-25q7-19-15-32c29-5 50 19 42 40l6-5c-4 31-15 61-53 54l8 4q-28 4-51-17Z"/>
      <path d="M192 97q31 19 6 42l10-2-8 14 9-3-4 11 11-3-1 7q14-7 22-29l-7 6q11-33-38-43Z" fill="${p('lace')}" stroke-width="1.8"/>
      <path d="M196 151q-8 15-31 15m45-6q-14 13-25 13" fill="none" stroke="#61638e" stroke-width="2"/>
    </g>`,
    ears:`<g class="cyp-ear">${ear(false)}${ear(true)}</g>`,
    head:`<path d="M59 64q1-12 17-25 42-33 85 0 11 9 20 23" fill="none" stroke="${line}" stroke-width="9"/>
      <path d="M59 64q1-12 17-25 42-33 85 0 11 9 20 23" fill="none" stroke="#4ae1ef" stroke-width="4"/>
      <path d="M72 49q-6-11 3-15-3-9 12-9 2-9 14-8 6-8 18-3 8-7 18 2 11-2 16 8 12-1 13 11 9 3 3 14Z" stroke="${line}" stroke-width="2.1" fill="${p('lace')}"/>
      <path d="M72 48q15-29 46-26 32-3 49 26" fill="none" stroke="${line}" stroke-width="4"/>
      <path d="M67 52q-4-13 9-13-2-9 11-9 4-8 13-6 8-6 18-4 10-4 20 3 10-2 14 5 10 0 13 9 12 4 5 15 4 10-5 13-5 7-14 1-13 0-15-6l-10-2-6-4-7 3-10 2-9 6-12 1q-13 5-15-5Z" fill="${p('lace')}" stroke="${line}" stroke-width="1.8"/>
      <path d="M77 43q10-18 40-17 36 0 47 19 6 15-7 15-21-6-36-13-11 1-33 10-17 4-11-14Z" fill="${p('fabric')}" stroke="${line}" stroke-width="2"/>
      <path d="M86 43q13 3 21-7m-17 8-2 4m9-5v4m6-7 2 4m28-9q9 12 22 10m-17-5-2 5m9-1-1 5m8-3 1 4" stroke="#fff4f3" stroke-width="1.9" fill="none"/>
      ${bow(175,61,.79,p('fabric'),line)}
      ${gem(175,61,.66,p('accent'),'#dcdaf7')}
      <g class="cyp-lock" stroke="${line}" stroke-width="1.5">
        <path d="M175 69q-1 7-2 19m4-20 4 17m-8 10-1 12m8-12 3 11" fill="none" stroke="#dfe8f4"/>
        <circle cx="177" cy="91" r="7.6" fill="${p('trim')}"/>
        <path d="M170 91h14m-7 2v4" fill="none"/><circle cx="177" cy="93" r="1.5" fill="${line}"/>
        <circle cx="172" cy="103" r="2.7" fill="${p('accent')}"/><circle cx="183" cy="103" r="2.7" fill="${p('accent')}"/>
        <path d="m172 106-4 13 6 1Zm11 0-1 14 6-1Z" fill="${p('lace')}"/>
      </g>`
  }
}
// Props appear during actual project transitions. The check mark is reserved for acceptance.
function toolsOfTrade(id,p){
  const reach=id==='fox'?8:id==='fish'?-3:0
  const sleeves=[false,true].map(flip=>`<g transform="${flip?'translate(240 0) scale(-1 1)':''}" stroke="${palette[id].line}" stroke-width="1.9">
    <path d="M106 133q-14-4-22 2c-11 8-8 22 1 25l10-6q5-1 8-10Z" fill="${id==='fox'?p('lace'):p('fabric')}"/>
    <path d="M81 151c-6 2-5 9 0 10q2 5 8 2l8-10q-2-7-7-4-5-3-9 2Z" fill="${p('lace')}"/>
  </g>`).join('')
  const hands=[false,true].map(flip=>`<g transform="${flip?'translate(240 0) scale(-1 1)':''}">
    <path transform="translate(${reach} 0)" d="M87 153c-7 0-8 11 1 12q7 1 6-3 3-2 0-6 0-3-7-3Z" stroke="#995665" fill="${p('skin')}" stroke-width="1.75"/>
  </g>`).join('')
  if(id==='dragon')return `<g class="cyp-prop">
    ${sleeves}
    <path d="M91 172h74q-2 5-9 5H92Z" fill="${p('trim')}" stroke="#595582" stroke-width="1.8"/>
    <path d="M93 173q-4 0-5-4l-6-28q-1-5 4-5h57q4 0 5 4l6 33Z" fill="${p('accent')}" stroke="#595582" stroke-width="2"/>
    <path d="M87 139h56" stroke="#ead9ff" stroke-width="1.5"/>
    <path class="cyp-light" d="M118 144q1 9 10 10-8 2-10 11-2-9-11-11 9-2 11-10Z" fill="#fff"/>
    ${hands}
  </g>`
  if(id==='fish')return `<g class="cyp-prop">
    ${sleeves}
    <g class="cyp-tray">
      <path d="M79 155q7 10 18 10h51q10 0 17-10Z" stroke="#54415a" stroke-width="2" fill="${p('gold')}"/>
      <ellipse cx="122" cy="155" rx="44" ry="5" fill="#82604d" stroke="#ffdc99" stroke-width="2.4"/>
      <path d="M111 156q-9 0-13-4h48q-4 4-13 4Zm23-20q14-6 12 4c0 5-6 9-12 8" fill="${p('lace')}" stroke="#403c6a" stroke-width="1.85"/>
      <path d="M105 133q-1 20 16 20t18-20Z" fill="${p('lace')}" stroke="#403c6a" stroke-width="1.8"/>
      <ellipse cx="122" cy="133" rx="17" ry="3.7" fill="#ce7b37" stroke="#403c6a" stroke-width="1.6"/>
      <path d="M114 133q4-2 8 0t8 0" stroke="#fff7d2" stroke-width="1.7" fill="none"/>
      ${gem(122,144,.5,p('accent'),'#1d6aa5')}
      <path class="cyp-steam" d="M133 128c4-6-5-7 0-13m5 11c4-5-3-6 0-9" stroke="white" stroke-width="2.3" fill="none"/>
    </g>${hands}
  </g>`
  return `<g class="cyp-prop">
    ${sleeves}
    <g transform="translate(120 154) rotate(7)">
      <rect x="-22" y="-24" width="44" height="53" rx="4" fill="#564763" stroke="#211936" stroke-width="1.9"/>
      <rect x="-18" y="-20" width="36" height="44" rx="2" fill="#fff9e6"/>
      <path d="M-9-18v-5q-1-3 5-3 0-4 4-4t4 4q6 0 5 3v5Z" stroke="#9f5938" stroke-width="1.6" fill="${p('gold')}"/>
      <g class="cyp-lines" stroke="#5e76bd" stroke-width="2.8" fill="none">
        <path d="M-10-8h20M-10 0H7m-17 8H3"/>
        <path d="m7 11 10-10 3 3-10 10-5 1Z" stroke="#82622e" fill="#ffbd54" stroke-width="1.5"/>
      </g>
      <path class="cyp-check" d="M-12 0-3 10 13-7" stroke="#178865" fill="none" stroke-width="4.6"/>
    </g>${hands}
  </g>`
}

function portrait(id,where){
  const prefix=`cyp-${where}-${id}`
  const p=name=>`url(#${prefix}-${name})`
  const colors={
    skin:['#ffd8ca','#ffefdc','#ffe0d6'],blush:['#ffc7b8','#ff8c8d','#ffc7bc'],lace:['#fffefc','#f2f4ff','#d8e0fa'],
    gold:['#fff7ce','#ffca67','#ee8f30'],horn:['#fffaf9','#e7dcff','#aaa1d1']
  }
  for(const [name,value] of Object.entries(palette[id]))if(Array.isArray(value))colors[name]=value
  const parts=({dragon:dragonParts,fish:whaleParts,fox:foxParts})[id](p)
  return `<svg class="cyp-animal" aria-hidden="true" viewBox="${where==='chip'?'36 0 168 156':'0 0 240 210'}" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <defs>${gradients(prefix,colors)}</defs>
    <g class="cyp-body">${parts.tail}${hairBack(id,p)}${dress(id,p)}
      <g class="cyp-head">${parts.ears}${face(id,p)}${fringe(id,p)}${sideLocks(id,p)}${parts.head}</g>
      <g class="cyp-arms">${arms(id,p)}</g>
      ${where!=='chip'?toolsOfTrade(id,p):''}
    </g></svg>`
}


const corners={
  blue:`<path d="M2 44V16L16 2h112M4 28l20-21h13l5 4h24L75 3"/>
    <path d="m17 16 3-5 3 5-3 5Z" fill="currentColor"/><circle cx="85" cy="8" r="1.5" fill="var(--cyp-glint)"/>`,
  dragon:`<path d="M2 55V27Q2 5 25 4h118M7 32Q9 11 24 10q11-1 11 5t-6 3q-2-3 1-4M36 10q11 8 18-2 6-7 13 0 4 3 8 1L96 3"/>
    <path d="m18 13 2.3 6L26 21l-5.7 2L18 29l-2.2-6L10 21l5.8-2Z" fill="var(--cyp-glint)" stroke="none"/>
    <circle cx="42" cy="7" r="1.8" fill="var(--cyp-glint)" stroke="none"/>`,
  fish:`<path d="M2 57Q16 45 6 30T14 5C40-4 51 20 76 8T121 3M5 25Q10 8 20 11t3 8q-3-1-1-4M30 10q26 16 55-1T139 6"/>
    <circle cx="14" cy="29" r="2.5"/><circle cx="38" cy="18" r="1.4" fill="var(--cyp-glint)"/>
    <path d="M74 7q-20 8-32 2c-9-4-13-4-18-5 19-6 38 6 50 3Z" fill="currentColor" opacity=".7"/>`,
  fox:`<path d="M2 52Q6 9 41 8T122 2M7 32Q13 7 66 13L99 4"/>
    <path d="M7 17Q3 7 15 2c1 7-2 12-8 15Zm9 8q1-11 13-11-1 9-13 11Zm17-16Q48 1 54 5q-6 5-21 4Z" stroke="none" fill="var(--cyp-glint)"/>
    <path d="M24 11Q31 3 32 2 20 2 17 8Zm30 5q12 2 19-5-9 0-19 5Z" fill="currentColor"/>`
}
function edging(id){
  return ['nw','ne','sw','se'].map(position=>`<svg class="cyp-${position}" viewBox="0 0 146 60" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5">${corners[id]}</svg>`).join('')
}

// Three miniature habitats share sky, shadow and foreground layers with the compact sidebar view.
const habitats={
  dragon:`<g fill="var(--cyp-range)">
    <path d="M0 92q26-31 51 3l17 15 37-30 45 26 39-11 45 25 42-42q16-21 37-1l17 14v117H0Z"/>
    <path d="M0 171q10-54 70-36 33-41 65 0l88 4q15-32 47-17 16-15 26-34 9 9 34 19v93H0Z"/>
    </g>
    <g fill="var(--cyp-cloud)"><path d="M0 134c9-4 27-5 36-2-2-24 31-28 40-7q22-6 24 13H0Zm326-25h-81q4-17 20-12c1-15 19-17 25-9 19-12 36 0 36 21Z"/>
    <path d="M0 187q15-23 41-11c4-34 56-38 66-3l112 5c12-24 30-20 43-14 6-28 47-40 62-17v70H0Z"/>
    <path d="M15 57q1-11 14-8c1-14 23-14 24-1q13-5 16 9Zm248-18q2-7 12-5 3-13 14-3 14-2 15 8Z" opacity=".74"/></g>
    <path d="M11 184q12-24 39-14c10-32 43-15 33-2-6 9-16 1-10-3m216 26q-11-11-7-21t16-4q7 7-3 8m-40-39h35" stroke="var(--cyp-light)" stroke-width="2.5" stroke-linecap="round" fill="none"/>`,
  fish:`<path d="M24 0 0 108v25L65 0Zm56 0L0 165l120-165Zm194 0-74 154L316 0Z" fill="var(--cyp-light)" opacity=".29"/>
    <path d="M0 167q36-38 91-7t102 6q74-15 132-37v79H0Z" fill="var(--cyp-range)"/>
    <path d="M0 200v-79c13 8 4 24 22 34-12-20-2-41-6-62 28 23 6 42 22 66-3-20 13-40 26-38-4 15-21 31-12 48l215 8q22-39-2-70 27 5 26 56c18-23-11-56 25-88-8 37-10 47-5 69l12-19v76Z" fill="var(--cyp-cloud)"/>
    <path d="M0 168q28-11 62 4 15 8 43 7l106 4c38-7 66-28 110-10v29H0Z" fill="var(--cyp-range)"/>
    <g fill="none" stroke="var(--cyp-light)" stroke-width="2" opacity=".86">
      <circle cx="39" cy="79" r="9"/><circle cx="58" cy="61" r="4"/><circle cx="282" cy="122" r="7"/><circle cx="268" cy="103" r="3"/>
      <path d="M0 19q37 13 72-4t77 2M199 15q18-6 46-3t75 2"/></g>`,
  fox:`<circle cx="57" cy="65" r="29" fill="var(--cyp-sun)"/>
    <path d="M0 96 23 81l21 22 34-40 74 58 60-17 39-43 21 24 32-33 19 17v128H0Z" fill="var(--cyp-range)"/>
    <g fill="var(--cyp-cloud)">
      <path d="M0 159q42-34 107 9l88 5q47-9 126-55v85H0Z"/>
      <path d="M7 160V79l26 37-10-1 18 26-13-1 18 23Zm34-6 14-24h-8l16-24 12 23h-6l20 33Zm211 0 16-28h-7l15-28 18 27h-7l12 28Zm25-22 20-37h-10l16-31 18 27v47Z"/></g>
    <g fill="var(--cyp-sun)"><path d="M12 26q19 3 20 14-12 0-20-14Zm289 4q-5 16-17 13 4-10 17-13ZM45 111q-4-13-16-12 4 8 16 12Zm224 57q10-11 24-7-12 9-24 7Z"/></g>`
}
function landscape(id){
  return `<svg class="cyp-land" viewBox="0 0 320 200" preserveAspectRatio="none" aria-hidden="true">
    ${habitats[id]}
    <g class="cyp-twinkle" fill="var(--cyp-light)">
      <path d="m65 86 2.4-7 2.6 7 6 2.6-6 2.4-2.6 7-2.4-7-6-2.4Zm179 43 2-6 2 6 6 2-6 2-2 6-2-6-6-2Zm4-82 1.5-5 1.5 5 5 1.5-5 1.5-1.5 5-1.5-5-5-1.5Z"/>
      <circle cx="21" cy="62" r="2.3"/><circle cx="288" cy="80" r="2"/><circle cx="110" cy="23" r="2"/><circle cx="83" cy="124" r="1.7"/>
    </g>
  </svg>`
}

const level=xp=>1+Math.floor(xp/8)
const nameOf=agent=>agent==='codex'?'Codex':agent==='zcode'?'ZCode':
  agent==='lead'?t('主控','Lead'):agent==='deputy'?t('副手','Deputy'):''
const motto=id=>({
  dragon:t('我守着分支，等你点火','Guarding the branch until you light the spark'),
  fish:t('摸鱼也算结对编程吗？','Does a fish count as a pair programmer?'),
  fox:t('耳朵已上线，等下一条指令','Ears up, waiting for the next command')
})[id]
const purr=(id,n)=>({
  dragon:[t('摸摸头，火力 +1','One pat, one more spark'),t('先把 bug 烤成小饼干','Freshly toasted bug biscuits'),t('今天只喷小火苗','Only tiny flames today')],
  fish:[t('咕噜，冒了个开心泡泡','One very happy bubble'),t('被摸鱼了！','You caught a fish!'),t('这行代码，游起来很顺','Smooth swimming through that code')],
  fox:[t('尾巴借你当手枕','You can borrow my tail'),t('别挠，我还要听日志','Ticklish! Listening to the logs'),t('耳朵也要摸一下','Behind the ears, please')]
})[id][(n-1)%3]
function caption(job,id){
  const demo=job?.mode==='demo'
  const lead=nameOf(job?.lead)||t('主 Agent','Lead')
  const tasks=job?.tasks||[]
  const running=tasks.find(task=>task.status==='running')
  const actor=nameOf(running?.owner)||t('任务','Task')
  const count=tasks.length?` ${tasks.filter(task=>task.status==='done').length}/${tasks.length}`:''
  const greeting={
    preview:t('演练待启动','Preview ready'),
    draft:t('草稿待派发','Draft ready'),
    queued:t('排队中，先伸个懒腰','Queued, time for a stretch'),
    planning:t(lead+' 在拆任务',lead+' is planning'),
    awaiting:t('分工待确认','Check the plan'),
    running:t(actor+' 执行中',actor+' running')+count,
    reviewing:t(lead+' 在复核',lead+' reviewing')+count,
    ready:t('待你验收','Ready for review')+count,
    accepted:t('已验收，收工！','Accepted! Time to rest'),
    changes:t('还要改一点','Changes requested'),
    cancelled:t('任务已取消','Cancelled'),
    interrupted:t('中断了，看看日志','Interrupted, check the log'),
    failed:t('失败了，看看日志','Failed, check the log')
  }
  const state=job?.status
  if(!state||!Object.hasOwn(greeting,state))return motto(id)
  return (demo&&state!=='preview'?t('演练 · ','Demo · '):'')+greeting[state]
}

// Only short replay markers are saved. No task bodies, titles or project identifiers go into preferences.
function marker(source){
  let value=2166136261
  for(let i=0;i<source.length;i++)value=Math.imul(value^source.charCodeAt(i),16777619)
  return (value>>>0).toString(36)
}
function rewards(prev,job,seen){
  if(!prev||!job?.id||job.id!==prev.id||prev.mode!==job.mode||!['native','api'].includes(job.mode)||job.revision<prev.revision)return 0
  let gained=0
  function credit(source,amount){
    const stamp=marker(JSON.stringify([job.mode,job.id,source]))
    if(seen.includes(stamp))return
    gained+=amount
    seen.push(stamp)
  }
  const before=new Map(prev.tasks.map(task=>[task.id,task.status]))
  for(const task of job.tasks){
    if(task.status==='done'&&before.has(task.id)&&before.get(task.id)!=='done')credit([task.id,task.attempts],2)
  }
  if(job.status==='accepted'&&prev.status!=='accepted')credit('accepted',5)
  if(seen.length>160)seen.splice(0,seen.length-160)
  return gained
}
function preferences(){
  let data,local=true
  try{data=JSON.parse(localStorage.getItem(key))}catch(e){local=e.name==='SyntaxError'}
  const xp={}
  for(const id of kinds)xp[id]=Number.isSafeInteger(data?.xp?.[id])&&data.xp[id]>0?data.xp[id]:0
  return {local,options:{
    active:kinds.includes(data?.active)?data.active:null,
    frame:frames.includes(data?.frame)?data.frame:'blue',
    collapsed:data?.collapsed===true,
    paused:data?.paused===true,
    seen:Array.isArray(data?.seen)?data.seen.filter(v=>typeof v==='string'&&/^[a-z0-9]{1,7}$/.test(v)).slice(-160):[],
    xp
  }}
}

function control(action,content,style='',title='',attrs=''){
  return `<button type="button" data-pal="${action}" class="${style}" ${title?`aria-label="${title}" title="${title}"`:''} ${attrs}>${content}</button>`
}
function portraitButton(id,where,playing){
  const name=playing?t('摸摸','Pet ')+label(id):t('打个招呼','Say hello')
  return control(playing?'pat':'greet',`<span class="cyp-animal-shadow"></span>${portrait(id,where)}
    <span class="cyp-pop" aria-hidden="true">${icon('heart',19)}</span>`,'cyp-tap',name)
}
function meter(id,options){
  const xp=options.xp[id]
  return `<span class="cyp-meter"><span class="cyp-level">Lv. ${level(xp)}</span>
    <progress aria-label="${t('成长值','Growth')}" max="8" value="${xp%8}"></progress>
    <span>${xp%8}/8 XP</span></span>`
}
function dockContent(id,options){
  const small=options.collapsed
  return `<div class="cyp-scene">${landscape(id)}${portraitButton(id,'rail',true)}</div>
    ${control('open',`<span class="cyp-id">${label(id)} <b>Lv. ${level(options.xp[id])}</b></span>
      <span class="cyp-status"></span>`,'cyp-name',t('打开工作伙伴','Open companions'))}
    ${control('collapse',icon(small?'more':'less'),'cyp-icon',small?t('展开伙伴','Expand'):t('收起伙伴','Minimize'))}`
}
function chooser(id,options,local){
  const playing=options.active===id
  const {active,paused,frame}=options
  const pat=t('摸摸头','Pet')
  const adopt=active?t('换成她','Switch'):t('领养她','Adopt')
  return `<div class="cyp-header">
    <h2 id="cyp-title">${icon('spark',20)}${t('工作伙伴','Companions')}</h2>
    <span class="cyp-tools">
      ${control('pause',icon(paused?'play':'pause',16),'cyp-icon',paused?t('恢复动画','Resume motion'):t('暂停动画','Pause motion'))}
      ${control('dismiss',icon('dismiss',19),'cyp-icon',t('关闭面板','Close panel'))}
    </span>
  </div>
  <div class="cyp-pad">
    <div class="cyp-feature" data-kind="${id}">
      <div class="cyp-scene">${landscape(id)}${portraitButton(id,'hero',playing)}</div>
    <div class="cyp-info"><div class="cyp-title">${fullName(id)}</div>
        <p class="cyp-status" role="status"></p>
        <div class="cyp-gauge">${meter(id,options)}</div>
        ${control(playing?'pat':'adopt',icon('heart')+(playing?pat:adopt),'cyp-cta')}
      </div>
    </div>
    <div class="cyp-choices" role="group" aria-label="${t('选择伙伴','Choose a companion')}">
      ${kinds.map(kind=>control('choose-'+kind,`<span class="cyp-face" data-kind="${kind}">${portrait(kind,'chip')}</span>
        <span class="cyp-chip-title">${label(kind)}</span>${active===kind?icon('check',16):''}`,'cyp-option','',
        `aria-pressed="${kind===id}"`)).join('')}
    </div>
    <p class="cyp-hint">${t('摸头 +1 XP，完成真实子任务 +2 XP，验收 +5 XP','Pet +1 XP · Live task +2 XP · Project accepted +5 XP')}</p>
    <h3>${icon('frame',16)}${t('工作台边框','Workspace border')}</h3>
    <div class="cyp-swatches" role="group" aria-label="${t('选择工作台边框','Choose a border')}">
      ${frames.map(kind=>control('frame-'+kind,`<span class="cyp-sample" data-frame="${kind}"></span>${frameName(kind)}`,'cyp-swatch','',
        `aria-pressed="${kind===frame}"`)).join('')}
    </div>
  </div>
  <div class="cyp-footer"><span>${local?t('仅存本机','Local only'):t('临时模式','Session only')} · ${t('伙伴不影响 Agent 分工','No changes to agent roles')}</span>
    ${control('disable',t('关闭伙伴与边框','Disable both'),'cyp-disable')}
  </div>`
}

let instance
export function initCompanions(){
  if(instance)return instance
  let {local,options}=preferences()
  let picked=options.active||'dragon',job=null,reply='',timer,helloTimer,greeting=''
  const bar=document.getElementById('sidebar')
  const main=document.querySelector('main')
  const edge=document.createElement('div')
  const dock=document.createElement('section')
  const panel=document.createElement('dialog')
  edge.className='cyp-frame'
  edge.setAttribute('aria-hidden','true')
  dock.className='cyp-dock'
  panel.className='cyp-dialog'
  panel.setAttribute('aria-labelledby','cyp-title')
  document.body.append(edge)

  function save(){
    try{localStorage.setItem(key,JSON.stringify(options));local=true}catch{local=false}
  }
  function paintFrame(){
    const id=options.frame
    if(edge.dataset.frame===id)return
    edge.dataset.frame=id
    edge.hidden=id==='off'
    edge.innerHTML=edge.hidden?'':edging(id)
  }
  function paintState(){
    for(const node of [dock,panel]){
      if(node===panel&&!panel.open)continue
      const id=node===panel?picked:options.active
      if(!id)continue
      const current=id===options.active
      const line=node.querySelector('.cyp-status')
      const text=current?(reply||caption(job,id)):(greeting||motto(id))
      if(line&&line.textContent!==text){
        line.textContent=text
        line.title=text
      }
      node.dataset.mood=!current?'idle':['running','planning','reviewing','ready','accepted'].includes(job?.status)?'busy':
        ['failed','cancelled','interrupted','changes'].includes(job?.status)?'quiet':'idle'
      node.toggleAttribute('data-accepted',current&&job?.status==='accepted')
      node.toggleAttribute('data-paused',options.paused)
      const gauge=node.querySelector('.cyp-gauge')
      if(gauge)gauge.innerHTML=meter(id,options)
      const badge=node.querySelector('.cyp-id b')
      if(badge)badge.textContent='Lv. '+level(options.xp[id])
    }
  }
  function place(){
    if(!options.active){dock.remove();return}
    const mobile=!bar||getComputedStyle(bar).position==='fixed'||getComputedStyle(bar).display==='none'
    const parent=mobile?main:bar
    if(!parent)return
    const anchor=mobile?parent.querySelector('#top,#topbar')?.nextElementSibling:parent.querySelector('.side-footer,footer')
    if(anchor!==dock&&(dock.parentElement!==parent||dock.nextElementSibling!==anchor))parent.insertBefore(dock,anchor||null)
    dock.classList.toggle('cyp-inline',mobile)
  }
  function paintDock(){
    if(options.active){
      dock.setAttribute('aria-label',t('工作伙伴','Companions'))
      dock.dataset.kind=options.active
      dock.toggleAttribute('data-small',options.collapsed)
      dock.innerHTML=dockContent(options.active,options)
    }
    place()
  }
  function paintPanel(focus){
    clearTimeout(helloTimer)
    greeting=''
    panel.classList.remove('cyp-patted')
    panel.innerHTML=chooser(picked,options,local)
    if(focus)panel.querySelector(`[data-pal="${focus}"]`)?.focus({preventScroll:true})
  }
  function refresh(focus){
    paintFrame()
    paintDock()
    if(panel.open)paintPanel(focus)
    paintState()
  }
  function celebrate(text){
    clearTimeout(timer)
    reply=text
    for(const node of [dock,panel]){
      if(node===panel&&(!panel.open||options.active!==picked))continue
      node.classList.remove('cyp-patted')
      void node.offsetWidth
      node.classList.add('cyp-patted')
    }
    timer=setTimeout(()=>{
      reply=''
      dock.classList.remove('cyp-patted')
      panel.classList.remove('cyp-patted')
      paintState()
    },1850)
    paintState()
  }
  function earn(amount,pat=false){
    const id=options.active
    const old=options.xp[id]
    const xp=options.xp[id]=old+amount
    save()
    const up=level(xp)!==level(old)
    const message=up?t('升级啦！','Level up! ')+`Lv. ${level(xp)}`:
      pat?purr(id,xp):caption(job,id)
    celebrate(message+` · +${amount} XP`)
  }
  function greet(){
    clearTimeout(helloTimer)
    greeting=({
      dragon:t('你好呀！翅膀给你留个座','Hi! One seat saved under my wing'),
      fish:t('欢迎回来，茶刚刚好','Welcome back! Tea is ready'),
      fox:t('我听到你来啦！','I heard you coming!')
    })[picked]
    panel.classList.remove('cyp-patted')
    void panel.offsetWidth
    panel.classList.add('cyp-patted')
    paintState()
    helloTimer=setTimeout(()=>{
      greeting=''
      panel.classList.remove('cyp-patted')
      paintState()
    },1850)
  }
  function update(data){
    const previous=job
    const {id,status,mode,revision,tasks,lead}=data||{}
    job={id,status,mode,revision,lead,tasks:Array.isArray(tasks)?tasks.map(({id,status,owner,attempts})=>({id,status,owner,attempts})):[]}
    if(!options.active)return
    const gained=rewards(previous,job,options.seen)
    if(gained)earn(gained)
    else{
      if(previous?.id!==id||previous?.status!==status)reply=''
      paintState()
    }
  }
  function open(){
    if(panel.open)return
    picked=options.active||'dragon'
    paintPanel()
    document.body.append(panel)
    panel.showModal()
    panel.scrollTop=0
    panel.querySelector('[data-pal="dismiss"]').focus({preventScroll:true})
    paintState()
  }
  function handle(event){
    const button=event.target.closest?.('[data-pal],[data-pets]')
    if(!button||button.disabled)return
    if(button.hasAttribute('data-pets')){open();return}
    if(!dock.contains(button)&&!panel.contains(button))return
    const action=button.dataset.pal
    if(action==='open'){open();return}
    if(action==='dismiss'){panel.close();return}
    if(action==='greet'){greet();return}
    if(action==='pat'){if(options.active)earn(1,true);return}
    if(action.startsWith('choose-')){
      const next=action.slice(7)
      if(kinds.includes(next))picked=next
      paintPanel(action)
      paintState()
      return
    }
    if(action==='adopt'){
      options.active=picked
      options.frame=picked
      options.collapsed=false
      reply=''
    }else if(action==='disable'){
      options.active=null
      options.frame='off'
      reply=''
      panel.close()
    }else if(action==='pause')options.paused=!options.paused
    else if(action==='collapse')options.collapsed=!options.collapsed
    else if(action.startsWith('frame-')&&frames.includes(action.slice(6)))options.frame=action.slice(6)
    else return
    save()
    refresh(action==='adopt'?'pat':action)
    if(action==='collapse')dock.querySelector('[data-pal="collapse"]').focus({preventScroll:true})
  }

  panel.addEventListener('keydown',event=>event.stopPropagation())
  panel.addEventListener('click',event=>{
    if(event.target!==panel)return
    const {left,top,right,bottom}=panel.getBoundingClientRect()
    if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)panel.close()
  })
  panel.addEventListener('close',()=>{
    if(panel.open)return
    panel.remove()
    panel.replaceChildren()
  })
  const hooks=new AbortController()
  const listen={signal:hooks.signal}
  document.addEventListener('click',handle,listen)
  window.addEventListener('resize',place,listen)
  window.addEventListener('storage',event=>{
    if(event.key!==key&&event.key!==null)return
    options=preferences().options
    reply=''
    refresh()
  },listen)
  // Both apps rebuild their navigation on language/theme changes.
  const observer=new MutationObserver(mutations=>{
    if(mutations.some(record=>record.type==='attributes'&&record.oldValue!==document.documentElement.lang))refresh()
    else if(options.active&&!dock.isConnected)place()
  })
  if(bar)observer.observe(bar,{childList:true})
  observer.observe(document.documentElement,{attributes:true,attributeOldValue:true,attributeFilter:['lang']})
  refresh()
  instance={update,destroy(){
    clearTimeout(timer)
    clearTimeout(helloTimer)
    hooks.abort()
    observer.disconnect()
    if(panel.open)panel.close()
    edge.remove()
    panel.remove()
    dock.remove()
    instance=null
  }}
  return instance
}
