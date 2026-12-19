(()=>{
 const credits=document.querySelectorAll('.qk-credit')
 fetch('/api/version',{cache:'no-store'}).then(r=>{
  if(!r.ok)throw Error()
  return r.json()
 }).then(({version,year})=>{
  for(const box of credits){
   box.querySelector('span').textContent='© '+year+' 晴空电视'
   box.querySelector('b').textContent='Web v'+version
  }
 }).catch(()=>{})
})()
