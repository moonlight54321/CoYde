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
