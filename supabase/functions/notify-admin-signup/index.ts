interface AdminProfileRecord {
  id: string
  email: string
  full_name: string | null
  role: string
  active: boolean
}

interface DatabaseWebhookPayload {
  type?: string
  table?: string
  schema?: string
  record?: AdminProfileRecord | null
}

function jsonResponse(body: Record<string, string>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const webhookSecret = Deno.env.get('ADMIN_WEBHOOK_SECRET')
  if (!webhookSecret) {
    console.error('ADMIN_WEBHOOK_SECRET is not configured')
    return jsonResponse({ error: 'Webhook is not configured' }, 500)
  }
  if (request.headers.get('x-admin-webhook-secret') !== webhookSecret) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  let payload: DatabaseWebhookPayload
  try {
    payload = await request.json()
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400)
  }

  if (payload.type !== 'INSERT' || payload.table !== 'admin_profiles' || payload.schema !== 'public') {
    return jsonResponse({ error: 'Unsupported database event' }, 400)
  }

  const profile = payload.record
  if (!profile || profile.role !== 'pending' || profile.active || !profile.email) {
    return jsonResponse({ status: 'ignored' }, 200)
  }

  const apiKey = Deno.env.get('RESEND_API_KEY')
  const recipient = Deno.env.get('ADMIN_ALERT_TO')
  const sender = Deno.env.get('ADMIN_ALERT_FROM')
  const appUrl = Deno.env.get('APP_URL')?.replace(/\/+$/, '')
  if (!apiKey || !recipient || !sender || !appUrl) {
    console.error('One or more email notification secrets are not configured')
    return jsonResponse({ error: 'Email notifications are not configured' }, 500)
  }

  const adminLoginUrl = `${appUrl}/admin/login`
  const name = profile.full_name?.trim() || 'Not provided'
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `admin-signup-${profile.id}`,
    },
    body: JSON.stringify({
      from: sender,
      to: [recipient],
      subject: 'New admin access request',
      text: [
        'A new administrator account has registered.',
        '',
        `Name: ${name}`,
        `Email: ${profile.email}`,
        '',
        'After confirming this account is trusted, activate its admin_profiles row in the Supabase SQL Editor.',
        `Admin login: ${adminLoginUrl}`,
      ].join('\n'),
    }),
  })

  if (!response.ok) {
    const details = await response.text()
    console.error(`Resend request failed (${response.status}): ${details}`)
    return jsonResponse({ error: 'Unable to send admin signup notification' }, 502)
  }

  return jsonResponse({ status: 'notification sent' }, 200)
})
