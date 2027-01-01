import { useEffect, useState } from 'react'
import { supabase, q, traduzErro } from './lib/supabase.js'
import { Field, Input, Icon } from './components/ui.jsx'
import { TIPOS_AREA } from './lib/refs.js'

const AREA_KEY = 'ff-area'
export function getChosenArea() { try { return Number(localStorage.getItem(AREA_KEY)) || null } catch { return null } }
function saveArea(id) {
  try {
    id ? localStorage.setItem(AREA_KEY, String(id)) : localStorage.removeItem(AREA_KEY)
    localStorage.setItem('ff-mode', id ? 'operador' : 'admin')   // admin que escolhe uma área entra no modo operador
  } catch {}
}

export default function Login() {
  const [hasUsers, setHasUsers] = useState(null)
  const [form, setForm] = useState({ nome: '', user: '', password: '', password2: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [areas, setAreas] = useState(null)
  const [area, setArea] = useState(undefined)   // undefined = ainda a escolher; null = administração
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  useEffect(() => {
    supabase.rpc('has_users').then(({ data, error }) => {
      if (error) { setErr(traduzErro(error.message)); setHasUsers(true) } else setHasUsers(!!data)
    })
    supabase.rpc('public_areas').then(({ data }) => setAreas(data || []))
  }, [])
  const lembrada = getChosenArea()
  const escolher = (id) => { setArea(id); saveArea(id); setErr(null) }
  const areaSel = (areas || []).find(a => a.id === area)

  async function entrar(e) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      let email = form.user.trim()
      if (!email.includes('@')) {
        email = await q(supabase.rpc('login_email', { p_username: email }))
        if (!email) throw new Error('Utilizador não encontrado ou inactivo.')
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password: form.password })
      if (error) throw new Error(traduzErro(error.message))
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  async function criarAdmin(e) {
    e.preventDefault(); setErr(null)
    if (form.password !== form.password2) return setErr('As senhas não coincidem.')
    setBusy(true)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: form.user.trim(), password: form.password, options: { data: { nome: form.nome.trim() } },
      })
      if (error) {
        if (error.message.toLowerCase().includes('already registered'))
          throw new Error('Este email já tem conta no Supabase (do app antigo). Usa o ficheiro supabase/admin.sql para a tornar admin, ou usa outro email.')
        throw new Error(traduzErro(error.message))
      }
      if (!data.session) {
        const r = await supabase.auth.signInWithPassword({ email: form.user.trim(), password: form.password })
        if (r.error) throw new Error(traduzErro(r.error.message))
      }
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  const first = hasUsers === false
  return (
    <div className="login">
      <div className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark"><i /></div>
          <div><b>FuelFlow</b><small>Gestão da bomba</small></div>
        </div>
        <div>
          <h1>Turnos, crédito e stock num só sítio.</h1>
          <p>Cada turno começa com os contadores do fecho anterior, cada lançamento a crédito fica no extrato do cliente, cada litro sai do tanque certo.</p>
        </div>
        <small style={{ color: '#7D8B99' }}>Estação de Serviço Quelimane</small>
      </div>
      <div className="login-form">
        {hasUsers === null ? <p className="muted">A ligar…</p> : first ? (
          <form className="stack" onSubmit={criarAdmin}>
            <div><h2>Criar conta de administrador</h2><p className="muted" style={{ marginTop: 4 }}>Ainda não há utilizadores. Esta primeira conta fica com acesso total.</p></div>
            <Field label="O teu nome"><Input required value={form.nome} onChange={set('nome')} autoComplete="name" /></Field>
            <Field label="Email"><Input required type="email" value={form.user} onChange={set('user')} autoComplete="email" /></Field>
            <Field label="Senha" hint="Pelo menos 6 caracteres"><Input required type="password" minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>
            <Field label="Repetir senha"><Input required type="password" minLength={6} value={form.password2} onChange={set('password2')} autoComplete="new-password" /></Field>
            {err && <div className="note err">{err}</div>}
            <button className="btn big" disabled={busy}>{busy ? 'A criar…' : 'Criar conta e entrar'}</button>
          </form>
        ) : area === undefined && (areas || []).length > 0 ? (
          <div className="stack" style={{ width: '100%', maxWidth: 420 }}>
            <div><h2>Onde vais trabalhar?</h2><p className="muted" style={{ marginTop: 4 }}>Escolhe a área e depois entra com o teu utilizador.</p></div>
            <div className="area-grid">
              {areas.map(a => (
                <button type="button" key={a.id} className={`area-btn ${lembrada === a.id ? 'last' : ''}`} onClick={() => escolher(a.id)}>
                  <b>{a.nome}</b>
                  <span className={a.ocupado ? 'neg' : 'pos'}>{a.ocupado ? 'Ocupado' : 'Livre'}</span>
                  <small>{TIPOS_AREA[a.tipo]}{lembrada === a.id ? ' · última usada' : ''}</small>
                </button>
              ))}
            </div>
            <button type="button" className="btn ghost" onClick={() => { setArea(null); saveArea(null) }}><Icon name="settings" />Administração</button>
          </div>
        ) : (
          <form className="stack" onSubmit={entrar}>
            {area !== undefined && (areas || []).length > 0 && (
              <div className="row between area-chosen">
                <span>{areaSel ? <>Área: <b>{areaSel.nome}</b></> : <b>Administração</b>}</span>
                <button type="button" className="btn ghost small" onClick={() => setArea(undefined)}>Mudar</button>
              </div>
            )}
            <h2>Entrar</h2>
            <Field label="Email ou nome de utilizador"><Input required value={form.user} onChange={set('user')} autoComplete="username" autoCapitalize="none" /></Field>
            <Field label="Senha"><Input required type="password" value={form.password} onChange={set('password')} autoComplete="current-password" /></Field>
            {err && <div className="note err">{err}</div>}
            <button className="btn big" disabled={busy}>{busy ? 'A entrar…' : 'Entrar'}</button>
            <p className="muted" style={{ fontSize: 13 }}>Esqueceste a senha? Pede ao administrador para definir uma nova.</p>
          </form>
        )}
      </div>
    </div>
  )
}
