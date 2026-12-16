const leads=document.querySelectorAll('[data-lead]')
const setAgent=(id,agent)=>{
  const el=document.getElementById(id)
  el.dataset.agent=agent
  el.textContent=agent==='codex'?'Codex':'ZCode'
}
for(const control of leads)control.addEventListener('click',()=>{
  const lead=control.dataset.lead
  for(const button of leads)button.setAttribute('aria-pressed',String(button===control))
  setAgent('flowLead',lead)
  setAgent('flowReview',lead)
  setAgent('flowFirst',lead==='codex'?'zcode':'codex')
  setAgent('flowSecond',lead==='codex'?'zcode':'codex')
  document.querySelector('.caption span:last-child').textContent=lead==='codex'?'01 / 02':'02 / 02'
})

// A local preview only. XP and adoption belong to the workbench.
for(const button of document.querySelectorAll('[data-companion]')){
  const image=button.querySelector('img')
  const idle=image.src
  const smile=new Image()
  let reset
  function warm(){
    if(!smile.src)smile.src='/'+button.dataset.companion+'-happy.png'
  }
  button.addEventListener('pointerenter',warm)
  button.addEventListener('focus',warm)
  button.addEventListener('click',async()=>{
    warm()
    try{await smile.decode()}catch{return}
    clearTimeout(reset)
    image.src=smile.src
    button.classList.add('smiling')
    reset=setTimeout(()=>{
      image.src=idle
      button.classList.remove('smiling')
    },1250)
  })
}
