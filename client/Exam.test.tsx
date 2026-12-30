import { test, expect } from 'nsh/test'
import { labs } from './course'
import { questions, grade, requiredLabs, unlocked, rewardCents } from './exam'

test('exam requires every lab and grades one complete paper', async()=>{
  expect(requiredLabs.slice().sort().join()).toBe(Object.keys(labs).sort().join())
  expect(unlocked(requiredLabs)).toBe(true)
  for(const id of requiredLabs){
    const missing=requiredLabs.filter(item=>item!==id)
    expect(unlocked(missing)).toBe(false)
    expect(unlocked([...missing,missing[0]])).toBe(false)
  }
  expect(questions.length).toBe(20)
  expect(new Set(questions.map(q=>q.id)).size).toBe(20)
  const key=[1,0,2,1,2,0,1,2,0,1,0,2,1,0,2,0,1,2,1,0]
  expect(grade(key)).toBe(100)
  const incomplete=key.slice()
  delete incomplete[10]
  expect(grade(incomplete)).toBe(null)
  for(let i=0;i<20;i++) for(let j=0;j<questions[i].options.length;j++){
    const a=key.slice()
    a[i]=j
    expect(grade(a)).toBe(key[i]===j?100:95)
  }
  for(const a of [key.slice(1),[...key,0],...[-1,3,0.5].map(x=>[x,...key.slice(1)])]) expect(grade(a)).toBe(null)
  expect([75,80,84,85,89,90,94,95,99,100].map(rewardCents).join()).toBe('0,0,0,5000,5000,12000,12000,22000,22000,50000')
})
