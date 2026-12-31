export interface PrivacySettings {
  TEST_PARENT_EMAIL_SHA256?: string
  PRIVACY_VERSION?: string
  PRIVACY_OPERATOR?: string
  PRIVACY_EMAIL?: string
  PRIVACY_CONTACT?: string
  PRIVACY_STORAGE?: string
  PRIVACY_RETENTION?: string
}

export function privacyPolicy(env: PrivacySettings) {
  const operator = env.PRIVACY_OPERATOR?.trim() ?? ''
  const email = env.PRIVACY_EMAIL?.trim() ?? ''
  const storage = env.PRIVACY_STORAGE?.trim() ?? ''
  const retention = env.PRIVACY_RETENTION?.trim() ?? ''
  const version = env.PRIVACY_VERSION?.trim() ?? ''
  const inApp = env.PRIVACY_CONTACT === 'in-app'
  const draft = !(operator && (inApp || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) && storage && retention && version)
  const trial = draft && !!env.TEST_PARENT_EMAIL_SHA256

  return {
    version: trial ? 'trial-1' : draft ? 'preview-1' : version,
    draft,
    inAppContact: inApp,
    sections: [
      {title:'服务与联系',text:trial ? '仅限受邀家长测试。除接收验证码的邮箱外，请只用虚构资料，不要填写真实儿童信息。测试账本保存在本机。正式运营主体及隐私联系渠道待确认。' : draft ? '当前为内测草案，请仅使用虚构资料。正式运营主体和隐私联系渠道待确认。' : inApp ? `${operator}提供家庭记账服务。家长登录后可在「个人资料」→「隐私政策」底部提交隐私申请，留下用于回复的邮箱。请勿在申请中填写密码、PIN、恢复码或儿童身份信息。` : `运营方为 ${operator}。隐私问题及个人信息权利请求可联系 ${email}。`},
      {title:'家长账户',text:'创建家庭由家长操作。我们保存账号、昵称、头像选择、时区和登录凭据的校验信息，用于登录、找回账户和区分家庭成员。普通家庭账号无需邮箱，请单独保管恢复码。仅邮箱账户使用邮箱接收验证码。'},
      {title:'儿童个人信息保护规则',text:'孩子账户由家长创建。添加前请确认你是孩子的监护人，并阅读本规则后单独同意。我们处理孩子昵称、头像选择、PIN 校验信息、零花钱账本、任务、心愿和学习进度，用于在家庭内记账和学习。可用昵称，请避免在记录中填写真实姓名、住址、学校等额外信息。家长可管理本家庭的数据。'},
      {title:'可选的照片',text:'只有主动为心愿选择照片或拍照时，才会请求访问你选择的照片或使用相机。选择内置图片也可使用心愿功能。照片保存在本机，手动选择云端备份时随账本上传，供家长和对应孩子查看。请避开人脸、证件等个人信息。'},
      {title:'服务商和存储',text:`Cloudflare 提供服务器、数据库、图片处理及存储。仅发送验证码时，Resend 会处理收件邮箱和邮件内容。${draft ? '数据处理地区待确认。' : storage}`},
      {title:'设备存储和备份',text:'日常账本和本机 PIN 校验信息保存在设备上。家长可在家庭账本保存一份本机副本，或手动上传到云端，云端仅保留最近 3 份成功备份。备份含学习记录、账本和照片，不含 PIN 或登录凭据。导出的文件未加密，请妥善保管。还原会替换本机账本，旧账迁移后云端原记录仍保留。清除网站数据或卸载会删除本机记录和本机副本。'},
      {title:'保留期限与个人信息权利',text:draft ? '正式保留期限和权利请求受理方式待确认。' : `${retention} 你可通过上述联系方式申请查阅、更正、复制或删除个人信息，撤回同意或注销账户。监护人可为孩子提出申请。`},
    ],
  }
}

export function privacyPage(policy: ReturnType<typeof privacyPolicy>) {
  const escape = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>家庭小富翁隐私政策</title><style>body{font:16px/1.7 system-ui,sans-serif;margin:32px auto;padding:0 20px;max-width:680px;color:#202338}h2{font-size:1.2rem}p{overflow-wrap:anywhere}</style>
<main><h1>家庭小富翁隐私政策</h1><p>版本 ${escape(policy.version)}${policy.draft ? ' · 内测草案' : ''}</p>${policy.sections.map(({title,text})=>`<section><h2>${escape(title)}</h2><p>${escape(text)}</p></section>`).join('')}</main></html>`, {
    headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      ...(policy.draft ? {'X-Robots-Tag':'noindex'} : {})},
  })
}
