interface ResendEnv {
  RESEND_API_KEY: string
  RESEND_FROM_EMAIL?: string
}

export async function sendVerificationCode(env:ResendEnv,email:string,code:string){
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',
    headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({
      from:env.RESEND_FROM_EMAIL||'家庭小富翁 <onboarding@resend.dev>',
      to:[email],
      subject:'家庭小富翁邮箱验证码',
      text:`你的验证码是 ${code}，请在 10 分钟内使用。若不是你本人操作，请忽略此邮件。`,
      html:`<p>你的验证码是 <strong>${code}</strong>，请在 10 分钟内使用。</p><p>若不是你本人操作，请忽略此邮件。</p>`,
    }),
  })
  if(!response.ok)throw new Error(`Resend request failed with status ${response.status}`)
}
