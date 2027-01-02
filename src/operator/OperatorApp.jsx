import { useEffect, useMemo, useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { loadShift, getHoses, getProducts, getClients, getSides, getTanks, getServiceTypes, TIPOS_AREA, ICONE_AREA, byId, valorLeitura, precoActual, GAS_TIPOS } from '../lib/refs.js'
import SwitchTankForm from '../components/SwitchTank.jsx'
import { getChosenArea, wantsReception } from '../Login.jsx'
import Reception from './Reception.jsx'
import { PhotoInput, PhotoButton, AddPhotoButton, uploadRequisicao } from '../components/Photo.jsx'
import { mt, lt, n2, hm, dt, dtt, duration, today, parseNum, METODOS_CAIXA } from '../lib/format.js'
import { Btn, Field, Input, Select, Icon, Meter, Loading, ErrorNote, Empty, EstadoTag, Modal, useAction, useToast, confirmar, Logo } from '../components/ui.jsx'
import { ShiftTotals, CashList } from '../components/ShiftReport.jsx'

const avisoRecepcao = { feito: false }

export default function OperatorApp({ profile, onLogout, onAdminMode }) {
  const { data, loading, error, reload } = useData(async () => {
    const [open, hoses, products, clients, history, sides, tanks, serviceTypes] = await Promise.all([
      q(supabase.from('shifts').select('*').eq('operador_id', profile.id).eq('estado', 'aberto').order('aberto_em')),
      getHoses(), getProducts(), getClients(),
      q(supabase.from('shifts').select('*').eq('operador_id', profile.id).neq('estado', 'aberto').order('aberto_em', { ascending: false }).limit(8)),
      getSides(), getTanks(), getServiceTypes(),
    ])
    return { open, hoses, products, clients, history, sides: byId(sides), tanks, serviceTypes }
  }, [profile.id])
  const [done, setDone] = useState(null)
  // Pode haver vários turnos abertos ao mesmo tempo (ex.: Loja e Gás com o mesmo caixa)
  const [activeSide, setActiveSide] = useState(() => getChosenArea())
  const [starting, setStarting] = useState(false)
  const opens = data?.open || []
  const active = opens.find(s => s.side_id === activeSide) || opens[0] || null
  const minhas = data ? Object.values(data.sides).filter(s => s.activo !== false && (profile.role === 'admin' || (profile.areas || []).includes(s.id))) : []
  const podeOutra = minhas.some(s => !opens.some(o => o.side_id === s.id))
  const switcher = opens.length > 0 && (opens.length > 1 || podeOutra) && (
    <div className="area-switch" role="tablist" aria-label="Os meus turnos">
      {opens.map(o => {
        const sd = data.sides[o.side_id]
        return <button key={o.id} role="tab" aria-selected={!starting && active?.id === o.id} className={!starting && active?.id === o.id ? 'on' : ''}
          onClick={() => { setStarting(false); setActiveSide(o.side_id) }}><Icon name={ICONE_AREA[sd?.tipo] || 'pump'} size={16} />{sd?.nome}</button>
      })}
      {podeOutra && <button className={`add ${starting ? 'on' : ''}`} onClick={() => setStarting(true)}><Icon name="plus" size={16} />Abrir outra área</button>}
    </div>
  )
  const podeReceber = profile.role === 'subgerente' || profile.role === 'admin'
  const [recepcao, setRecepcao] = useState(() => wantsReception() && podeReceber)
  const toastMsg = useToast()
  useEffect(() => {
    if (wantsReception() && !podeReceber && !avisoRecepcao.feito) avisoRecepcao.feito = true, toastMsg('A recepção de combustível é só para o subgerente. Pede ao administrador se precisares deste acesso.', 'err')
  }, []) // eslint-disable-line

  return (
    <div className="op">
      <header className="op-head"><div className="op-head-in">
        <Logo size={36} title="FuelFlow" />
        <div className="title">
          <b>{recepcao ? 'Recepção' : active && !starting ? (data.sides[active.side_id]?.nome || 'Turno') : profile.nome}</b>
          <small>{active && !starting ? `${profile.nome} · Turno #${active.id} desde ${hm(active.aberto_em)}` : opens.length ? `${opens.length} turno${opens.length > 1 ? 's' : ''} aberto${opens.length > 1 ? 's' : ''}` : 'Sem turno aberto'}</small>
        </div>
        <div className="spacer" />
        {podeReceber && <button className={`icon-btn ${recepcao ? 'on' : ''}`} onClick={() => setRecepcao(r => !r)} aria-pressed={recepcao} aria-label="Recepção"><Icon name="tank" /><span>Recepção</span></button>}
        {onAdminMode && <button className="icon-btn" onClick={onAdminMode}>Admin</button>}
        <button className="icon-btn" onClick={onLogout} aria-label="Sair"><Icon name="logout" /><span>Sair</span></button>
      </div></header>
      {recepcao ? <Reception onBack={() => setRecepcao(false)} />
        : loading && !data ? <Loading /> : error ? <div className="op-body"><ErrorNote error={error} onRetry={reload} /></div>
        : done ? <ClosedScreen shift={done} side={data.sides[done.side_id]?.nome} tipo={data.sides[done.side_id]?.tipo} onOk={() => { setDone(null); reload() }} />
        : active && !starting ? <OpenShift key={active.id} shiftId={active.id} refs={data} reloadRefs={reload} onClosed={(s) => setDone(s)} switcher={switcher} />
        : <StartShift refs={data} history={data.history} switcher={switcher} onCancel={opens.length ? () => setStarting(false) : null}
            onOpened={(side) => { setStarting(false); setActiveSide(side); reload() }} />}
    </div>
  )
}

// ---------------------------------------------------------------- Abrir turno
function StartShift({ refs, history, onOpened, onCancel, switcher }) {
  const act = useAction()
  const prod = byId(refs.products)
  const status = useData(() => q(supabase.rpc('side_status')), [])
  const [side, setSide] = useState(null)
  const [busy, setBusy] = useState(false)
  const sides = status.data || []
  const pedida = getChosenArea()
  const semAcesso = status.data && pedida && !sides.some(x => x.side_id === pedida)
  useEffect(() => {
    if (side == null && pedida && sides.some(x => x.side_id === pedida && !x.turno_id)) setSide(pedida)
  }, [status.data]) // eslint-disable-line
  const chosen = sides.find(s => s.side_id === side)
  const hoses = refs.hoses.filter(h => h.activo && h.side_id === side)
  const bombasArea = chosen?.tipo === 'combustivel'
  const bombas = [...new Set(hoses.map(h => h.bomba || ''))]

  async function abrir() {
    setBusy(true)
    const ok = await act(() => q(supabase.rpc('open_shift', { p_side_id: side })), `Turno aberto: ${chosen?.nome}`)
    setBusy(false)
    if (ok) onOpened(side)
    else status.reload()
  }

  return (
    <>
      <div className="op-body">
        {switcher}
        <div className="op-title"><h1>{onCancel ? 'Abrir outra área' : 'Abrir turno'}</h1><p className="muted">{onCancel ? 'Podes ter a Loja e o Gás abertos ao mesmo tempo. Cada área tem o seu fecho.' : 'Confirma a área e os contadores, depois abre o turno.'}</p></div>
        <ErrorNote error={status.error} onRetry={status.reload} />
        {semAcesso && <div className="note warn">Não tens autorização para trabalhar na área escolhida no login. Escolhe uma das tuas áreas.</div>}
        {status.loading && !status.data ? <Loading /> : sides.length === 0 ? <Empty title="Não tens áreas autorizadas">Pede ao administrador para te dar acesso a uma área.</Empty> : (
          <div className="stack" style={{ gap: 10 }} role="radiogroup" aria-label="Área">
            {sides.map(s => {
              const ocupado = !!s.turno_id
              if (onCancel && s.meu) return null
              return (
                <label key={s.side_id} className={`hose-pick ${side === s.side_id ? 'on' : ''} ${ocupado ? 'busy' : ''}`}>
                  <input type="radio" name="lado" disabled={ocupado} checked={side === s.side_id} onChange={() => setSide(s.side_id)} />
                  <span className="area-ico"><Icon name={ICONE_AREA[s.tipo] || 'pump'} size={20} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between"><b style={{ fontSize: 18 }}>{s.nome}</b><span className="muted">{s.tipo === 'combustivel' ? `${s.mangueiras} mangueiras` : ''}</span></div>
                    <div className={ocupado ? 'neg' : 'pos'} style={{ fontSize: 14, marginTop: 2 }}>
                      {ocupado ? `Ocupado: ${s.operador}, desde ${hm(s.aberto_em)}` : 'Livre'}
                    </div>
                  </div>
                </label>
              )
            })}
          </div>
        )}

        {side && bombasArea && (
          <section className="stack" style={{ gap: 8 }}>
            <h2 style={{ marginTop: 6 }}>Contadores iniciais</h2>
            <p className="muted">Confirma que cada contador da bomba mostra estes números (electrónico em cima, manual em baixo):</p>
            {bombas.map(b => (
              <div key={b} className="reading" style={{ gap: 8 }}>
                <b>{b}</b>
                {hoses.filter(h => (h.bomba || '') === b).map(h => (
                  <div key={h.id} className="row between">
                    <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: prod[h.product_id]?.cor }} />{h.codigo} <span className="muted">{prod[h.product_id]?.nome}</span></span>
                    <span className="stack" style={{ gap: 2, alignItems: 'flex-end' }}><Meter value={h.leitura_actual} size="sm" /><small className="muted num">Manual {n2(h.leitura_manual ?? 0)}</small></span>
                  </div>
                ))}
              </div>
            ))}
          </section>
        )}

        {history.length > 0 && (
          <section className="panel" style={{ marginTop: 10 }}>
            <div className="panel-head"><h3>Os meus últimos turnos</h3></div>
            <table className="t"><tbody>{history.map(s => {
              const d = Number(s.diferenca)
              return (
                <tr key={s.id}><td><b>#{s.id}</b> <span className="muted">{sides.find(x => x.side_id === s.side_id)?.nome} · {dtt(s.aberto_em)}</span></td><td><EstadoTag estado={s.estado} /></td>
                  <td className={`right num ${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}`}>{d === 0 ? 'Certo' : (d > 0 ? '+' : '') + mt(d)}</td></tr>
              )
            })}</tbody></table>
          </section>
        )}
      </div>
      {sides.length > 0 && <div className="op-foot"><div>
        <Btn big disabled={!side || busy || (bombasArea && !hoses.length)} onClick={abrir}>{busy ? 'A abrir…' : chosen ? `Abrir turno: ${chosen.nome}` : 'Escolhe a área'}</Btn>
      </div></div>}
    </>
  )
}

// ---------------------------------------------------------------- Turno aberto
function OpenShift({ shiftId, refs, reloadRefs, onClosed, switcher }) {
  const [tab, setTab] = useState(null)
  const [troca, setTroca] = useState(false)
  const { data, loading, error, reload } = useData(() => loadShift(shiftId), [shiftId])
  const prod = byId(refs.products), hoses = byId(refs.hoses), cli = byId(refs.clients)

  if (loading && !data) return <Loading />
  if (error) return <div className="op-body"><ErrorNote error={error} onRetry={reload} /></div>
  const tipo = refs.sides[data.shift.side_id]?.tipo || 'combustivel'
  const ctx = { ...data, prod, hoses, cli, refs, reload, tipo }
  const bombas = tipo === 'combustivel'
  const tabs = bombas
    ? [['credito', 'Crédito', data.credit.length], ['fecho', 'Fecho']]
    : tipo === 'loja' ? [['loja', 'Vendas'], ['fecho', 'Fecho']]
    : tipo === 'oleos' ? [['oleos', 'Vendas', data.other.length], ['fecho', 'Fecho']]
    : tipo === 'gas' ? [['gas', 'Botijas', data.gas.length], ['fecho', 'Fecho']]
    : [['servicos', 'Serviços', data.services.length], ['fecho', 'Fecho']]
  const cur = tab && tabs.some(([k]) => k === tab) ? tab : tabs[0][0]
  // Tanques a trabalhar neste lado que estão perto do fim (nível mínimo, ou lastro + 500 L)
  // Troca de tanque só faz sentido quando há mais de um tanque do mesmo produto neste lado
  const tanquesLado = refs.tanks.filter(t => t.side_id === data.shift.side_id && t.activo !== false)
  const podeTrocar = (pid) => tanquesLado.filter(t => t.product_id === pid).length > 1
  const haTrocas = tanquesLado.some(t => podeTrocar(t.product_id))
  const aAcabar = tanquesLado.filter(t => t.estado === 'activo' && podeTrocar(t.product_id)).filter(t => {
    const limite = Number(t.nivel_minimo) > 0 ? Number(t.nivel_minimo) : Number(t.lastro ?? 200) + 500
    return Number(t.nivel_actual) <= limite
  })

  return (
    <div className="op-body" style={{ paddingTop: 6 }}>
      {switcher}
      <div className="op-sticky">
        <div className="seg" role="tablist">
          {tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{n > 0 && <span className="count">{n}</span>}</button>)}
        </div>
      </div>
      {aAcabar.map(t => (
        <div key={t.id} className="note warn tank-warn" role="alert">
          <Icon name="alert" size={22} />
          <div style={{ flex: 1 }}><b>{t.nome} deve estar a acabar.</b> Quando a bomba deixar de puxar, regista a troca.</div>
          <Btn small onClick={() => setTroca(t.product_id)}>Trocar</Btn>
        </div>
      ))}
      {cur === 'credito' && <CreditTab {...ctx} />}
      {cur === 'outras' && <OtherTab {...ctx} />}
      {cur === 'loja' && <ShopTab {...ctx} />}
      {cur === 'oleos' && <OtherTab {...ctx} oleos />}
      {cur === 'servicos' && <ServicesTab {...ctx} />}
      {cur === 'gas' && <GasTab {...ctx} />}
      {cur === 'fecho' && <CloseTab {...ctx} onClosed={onClosed} />}
      {bombas && haTrocas && <Btn variant="secondary" icon="tank" onClick={() => setTroca(true)}>Trocar tanque (tanque chegou ao lastro)</Btn>}
      {troca && <SwitchTankForm productId={typeof troca === 'number' ? troca : undefined} sideId={data.shift.side_id} sideName={refs.sides[data.shift.side_id]?.nome} shiftId={shiftId}
        tanks={refs.tanks} hoses={refs.hoses} products={refs.products}
        onClose={() => setTroca(false)} onSaved={() => { setTroca(false); reload(); reloadRefs() }} />}
    </div>
  )
}

function CreditTab({ shift, credit, prod, cli, refs, reload }) {
  const act = useAction()
  const [novo, setNovo] = useState(false)
  const total = credit.reduce((a, c) => a + Number(c.total), 0)
  const apagar = (c) => confirmar(`Apagar o lançamento de ${cli[c.client_id]?.nome} (${mt(c.total)})?`) &&
    act(() => q(supabase.from('credit_sales').delete().eq('id', c.id)), 'Lançamento apagado').then(ok => ok && reload())
  return (
    <>
      <Btn big icon="plus" onClick={() => setNovo(true)}>Novo lançamento a crédito</Btn>
      {credit.length === 0 ? <Empty title="Nenhum lançamento neste turno">Regista aqui cada abastecimento a crédito, com a requisição do cliente.</Empty> : (
        <section className="panel">
          <div className="panel-head"><h3>Lançamentos do turno</h3><div className="spacer" /><b className="num">{mt(total)}</b></div>
          <table className="t"><tbody>{credit.slice().reverse().map(c => (
            <tr key={c.id}>
              <td><b>{cli[c.client_id]?.nome}</b>
                <div className="muted" style={{ fontSize: 13 }}>{n2(c.quantidade)} {prod[c.product_id]?.unidade} {prod[c.product_id]?.nome} · {[c.requisicao && 'Req. ' + c.requisicao, c.matricula].filter(Boolean).join(' · ')}</div>
                <div style={{ marginTop: 4 }}>{c.foto_path ? <PhotoButton path={c.foto_path} small={false} /> : <AddPhotoButton saleId={c.id} onDone={reload} />}</div></td>
              <td className="right num"><b>{mt(c.total)}</b></td>
              <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar(c)}>✕</button></td>
            </tr>
          ))}</tbody></table>
        </section>
      )}
      {novo && <OpCreditForm shift={shift} refs={refs} onClose={() => setNovo(false)} onSaved={() => { setNovo(false); reload() }} />}
    </>
  )
}

function OpCreditForm({ shift, refs, onClose, onSaved }) {
  const toast = useToast()
  const clients = refs.clients.filter(c => c.activo)
  const fuels = refs.products.filter(p => p.activo && p.tipo === 'combustivel')
  const [f, setF] = useState({ client_id: '', product_id: fuels[0]?.id || '', modo: 'litros', qtd: '', requisicao: '', matricula: '', motorista: '' })
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState(null)
  const [foto, setFoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const p = fuels.find(x => x.id === Number(f.product_id))
  const preco = Number(p?.preco || 0)
  const num = parseNum(f.qtd) || 0
  const litros = f.modo === 'litros' ? num : preco ? Math.round((num / preco) * 100) / 100 : 0
  const total = Math.round(litros * preco * 100) / 100
  const lista = clients.filter(c => !busca || c.nome.toLowerCase().includes(busca.toLowerCase()))

  useEffect(() => {
    setStatus(null)
    if (!f.client_id) return
    q(supabase.rpc('client_credit_status', { p_client_id: Number(f.client_id) })).then(r => setStatus(r?.[0] || null)).catch(() => {})
  }, [f.client_id])
  const limite = Number(status?.limite_credito || 0)
  const pre = status?.modalidade === 'pre'
  const disponivel = pre ? Math.max(0, -Number(status?.saldo || 0)) : 0
  const semSaldo = pre && total > disponivel + 0.005
  const passa = !pre && limite > 0 && Number(status?.saldo || 0) + total > limite

  async function save(e) {
    e.preventDefault(); setErr(null)
    if (!f.client_id) return setErr('Escolhe o cliente.')
    if (!litros || litros <= 0) return setErr('Indica a quantidade.')
    if (semSaldo) return setErr(`Saldo pré-pago insuficiente. Disponível: ${mt(disponivel)}.`)
    if (passa && !confirmar('Este cliente vai passar o limite de crédito. Registar mesmo assim?')) return
    if (!foto && !confirmar('Registar sem foto da requisição? Podes juntar a foto depois, na lista do turno.')) return
    setBusy(true)
    try {
      const foto_path = foto ? await uploadRequisicao(foto) : null
      await q(supabase.from('credit_sales').insert({
        client_id: Number(f.client_id), shift_id: shift.id, data: today(), product_id: Number(f.product_id), quantidade: litros,
        requisicao: f.requisicao.trim() || null, matricula: f.matricula.trim().toUpperCase() || null, motorista: f.motorista.trim() || null,
        foto_path,
      }))
      toast(foto_path ? 'Lançamento registado com foto' : 'Lançamento registado')
      onSaved()
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  return (
    <Modal title="Novo lançamento a crédito" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Cliente">
          {clients.length > 8 && <Input placeholder="Procurar cliente" value={busca} onChange={e => setBusca(e.target.value)} style={{ marginBottom: 6 }} />}
          <Select required value={f.client_id} onChange={set('client_id')} size={clients.length > 8 ? 5 : undefined}>
            {clients.length <= 8 && <option value="">Escolher cliente…</option>}
            {lista.map(c => <option key={c.id} value={c.id}>{c.nome}{c.modalidade === 'pre' ? ' (pré-pago)' : ''}</option>)}
          </Select>
        </Field>
        {pre && (
          <div className={`note ${semSaldo ? 'err' : 'ok'}`}>
            Cliente pré-pago. Saldo disponível: <b className="num">{mt(disponivel)}</b>
            {total > 0 && !semSaldo && <> · fica com <b className="num">{mt(disponivel - total)}</b></>}
            {semSaldo && <><br />Este abastecimento passa o saldo. Abastece no máximo <b className="num">{mt(disponivel)}</b>{preco ? <> ({n2(Math.floor(disponivel / preco * 100) / 100)} {p?.unidade})</> : null}.</>}
          </div>
        )}
        {passa && <div className="note err">Atenção: com este abastecimento o cliente passa o limite de crédito ({mt(limite)}).</div>}
        <Field label="Produto">
          <Select required value={f.product_id} onChange={set('product_id')}>{fuels.map(x => <option key={x.id} value={x.id}>{x.nome} — {mt(x.preco)}/{x.unidade}</option>)}</Select>
        </Field>
        <div className="row" role="radiogroup" aria-label="Registar por">
          <label className="check"><input type="radio" name="modo" checked={f.modo === 'litros'} onChange={() => setF(x => ({ ...x, modo: 'litros' }))} />Por quantidade</label>
          <label className="check"><input type="radio" name="modo" checked={f.modo === 'valor'} onChange={() => setF(x => ({ ...x, modo: 'valor' }))} />Por valor (MT)</label>
        </div>
        <Field label={f.modo === 'litros' ? `Quantidade (${p?.unidade || 'L'})` : 'Valor abastecido (MT)'}>
          <Input className="big" required value={f.qtd} onChange={set('qtd')} inputMode="decimal" />
        </Field>
        <div className="grid2">
          <Field label="Nº requisição"><Input value={f.requisicao} onChange={set('requisicao')} /></Field>
          <Field label="Matrícula"><Input value={f.matricula} onChange={set('matricula')} autoCapitalize="characters" /></Field>
        </div>
        <Field label="Motorista"><Input value={f.motorista} onChange={set('motorista')} /></Field>
        <PhotoInput file={foto} onChange={setFoto} />
        <div className="kv total"><span>{n2(litros)} {p?.unidade} × {n2(preco)}</span><span className="num">{mt(total)}</span></div>
        {err && <div className="note err">{err}</div>}
        <Btn big disabled={busy || semSaldo} onClick={save}>{busy ? (foto ? 'A enviar a foto…' : 'A guardar…') : semSaldo ? 'Saldo insuficiente' : 'Registar lançamento'}</Btn>
      </form>
    </Modal>
  )
}

function OtherTab({ shift, other, prod, refs, reload, oleos }) {
  const act = useAction()
  const items = refs.products.filter(p => p.activo && (oleos ? p.tipo === 'lubrificante' : p.tipo !== 'combustivel'))
  const [f, setF] = useState({ product_id: items[0]?.id || '', qtd: '1' })
  const total = other.reduce((a, o) => a + Number(o.total), 0)
  async function add(e) {
    e.preventDefault()
    const qtd = parseNum(f.qtd)
    if (!qtd || qtd <= 0) return
    if (await act(() => q(supabase.from('other_sales').insert({ shift_id: shift.id, product_id: Number(f.product_id), quantidade: qtd })), 'Venda registada')) {
      setF(x => ({ ...x, qtd: '1' })); reload()
    }
  }
  const apagar = (o) => confirmar('Apagar esta venda?') && act(() => q(supabase.from('other_sales').delete().eq('id', o.id)), 'Venda apagada').then(ok => ok && reload())
  if (!items.length) return oleos
    ? <Empty title="Sem óleos na tabela">O administrador regista os óleos em Configuração › Produtos e preços, com o tipo Lubrificante.</Empty>
    : <Empty title="Sem produtos de loja">O administrador pode registar lubrificantes e outros produtos em Configuração.</Empty>
  return (
    <>
      <form className="panel panel-body stack" onSubmit={add}>
        <p className="muted">{oleos ? 'Óleos e lubrificantes vendidos a pronto neste turno.' : 'Lubrificantes e outros produtos vendidos a pronto neste turno.'}</p>
        <Field label="Produto"><Select value={f.product_id} onChange={e => setF(x => ({ ...x, product_id: e.target.value }))}>{items.map(p => <option key={p.id} value={p.id}>{p.nome} — {mt(p.preco)}</option>)}</Select></Field>
        <Field label="Quantidade"><Input className="big" value={f.qtd} onChange={e => setF(x => ({ ...x, qtd: e.target.value }))} inputMode="decimal" /></Field>
        <button className="btn big">Registar venda</button>
      </form>
      {other.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h3>Vendido neste turno</h3><div className="spacer" /><b className="num">{mt(total)}</b></div>
          <table className="t"><tbody>{other.map(o => (
            <tr key={o.id}><td>{n2(o.quantidade)} × {prod[o.product_id]?.nome}</td><td className="right num"><b>{mt(o.total)}</b></td>
              <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar(o)}>✕</button></td></tr>
          ))}</tbody></table>
        </section>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Loja: total vendido
function ShopTab({ shift, services, reload }) {
  const act = useAction()
  const [valor, setValor] = useState('')
  const [desc, setDesc] = useState('')
  const total = services.reduce((a, x) => a + Number(x.valor), 0)
  async function add(e) {
    e.preventDefault()
    const v = parseNum(valor)
    if (!v || v <= 0) return
    if (await act(() => q(supabase.from('area_services').insert({ shift_id: shift.id, descricao: desc.trim() || 'Vendas da loja', valor: v })), 'Venda registada')) {
      setValor(''); setDesc(''); reload()
    }
  }
  const apagar = (x) => confirmar(`Apagar ${mt(x.valor)}?`) && act(() => q(supabase.from('area_services').delete().eq('id', x.id)), 'Apagado').then(ok => ok && reload())
  return (
    <>
      <form className="panel panel-body stack" onSubmit={add}>
        <p className="muted">Regista o total vendido na loja. Podes registar várias vezes no turno (por exemplo, a cada fecho da caixa registadora).</p>
        <Field label="Valor vendido (MT)"><Input className="big" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} /></Field>
        <Field label="Descrição (opcional)"><Input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Vendas da loja" /></Field>
        <button className="btn big">Registar venda</button>
      </form>
      {services.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h3>Registado neste turno</h3><div className="spacer" /><b className="num">{mt(total)}</b></div>
          <table className="t"><tbody>{services.slice().reverse().map(x => (
            <tr key={x.id}><td>{x.descricao}<div className="muted" style={{ fontSize: 12 }}>{hm(x.created_at)}</div></td>
              <td className="right num"><b>{mt(x.valor)}</b></td>
              <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar(x)}>✕</button></td></tr>
          ))}</tbody></table>
        </section>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Lavagem / Recauchutagem: serviços
function ServicesTab({ shift, services, refs, reload, tipo }) {
  const act = useAction()
  const [novo, setNovo] = useState(false)
  const types = Object.fromEntries((refs.serviceTypes || []).map(t => [t.id, t]))
  const total = services.reduce((a, x) => a + Number(x.valor), 0)
  const apagar = (x) => confirmar(`Apagar o serviço ${x.matricula || ''} (${mt(x.valor)})?`) &&
    act(() => q(supabase.from('area_services').delete().eq('id', x.id)), 'Serviço apagado').then(ok => ok && reload())
  return (
    <>
      <Btn big icon="plus" onClick={() => setNovo(true)}>Novo serviço</Btn>
      {services.length === 0 ? <Empty title="Nenhum serviço neste turno">Regista cada {tipo === 'lavagem' ? 'lavagem' : 'serviço'} com a matrícula da viatura.</Empty> : (
        <section className="panel">
          <div className="panel-head"><h3>{services.length} serviço{services.length > 1 ? 's' : ''}</h3><div className="spacer" /><b className="num">{mt(total)}</b></div>
          <table className="t"><tbody>{services.slice().reverse().map(x => (
            <tr key={x.id}>
              <td><b>{x.matricula || 'Sem matrícula'}</b>
                <div className="muted" style={{ fontSize: 13 }}>{types[x.service_type_id]?.nome || x.descricao}{Number(x.quantidade) !== 1 ? ` × ${n2(x.quantidade)}` : ''} · {x.feito_por || '—'} · {hm(x.created_at)}</div></td>
              <td className="right num"><b>{mt(x.valor)}</b></td>
              <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar(x)}>✕</button></td>
            </tr>
          ))}</tbody></table>
        </section>
      )}
      {novo && <ServiceForm shift={shift} tipo={tipo} types={(refs.serviceTypes || []).filter(t => t.area_tipo === tipo && t.activo)} services={services}
        onClose={() => setNovo(false)} onSaved={() => { setNovo(false); reload() }} />}
    </>
  )
}

function ServiceForm({ shift, tipo, types, services, onClose, onSaved }) {
  const toast = useToast()
  const lastWorker = (() => { try { return localStorage.getItem('ff-feito-por-' + tipo) || '' } catch { return '' } })()
  const [f, setF] = useState({ type: types[0]?.id ?? 'outro', descricao: '', matricula: '', feito_por: lastWorker, quantidade: '1', valor: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const t = types.find(x => x.id === f.type)
  const fixo = t && Number(t.preco) > 0
  const qtd = parseNum(f.quantidade) || 1
  const valor = fixo ? Number(t.preco) * qtd : (parseNum(f.valor) || 0)
  const nomes = [...new Set(services.map(x => x.feito_por).filter(Boolean))]
  async function save(e) {
    e?.preventDefault(); setErr(null)
    if (!f.matricula.trim()) return setErr('Escreve a matrícula da viatura.')
    if (!f.feito_por.trim()) return setErr('Escreve quem fez o serviço.')
    if (f.type === 'outro' && !f.descricao.trim()) return setErr('Descreve o serviço.')
    if (!fixo && valor <= 0) return setErr('Escreve o valor cobrado.')
    setBusy(true)
    try {
      await q(supabase.from('area_services').insert({
        shift_id: shift.id, service_type_id: f.type === 'outro' ? null : f.type, descricao: f.type === 'outro' ? f.descricao.trim() : t?.nome,
        matricula: f.matricula.trim().toUpperCase(), feito_por: f.feito_por.trim(), quantidade: qtd, valor,
      }))
      try { localStorage.setItem('ff-feito-por-' + tipo, f.feito_por.trim()) } catch {}
      toast('Serviço registado')
      onSaved()
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <Modal title="Novo serviço" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="field">
          <span>Serviço</span>
          <div className="prod-pick" role="radiogroup" aria-label="Serviço">
            {types.map(x => (
              <button type="button" key={x.id} role="radio" aria-checked={f.type === x.id} className={`prod-btn svc ${f.type === x.id ? 'on' : ''}`} onClick={() => setF(v => ({ ...v, type: x.id }))}>
                <span>{x.nome}{Number(x.preco) > 0 && <small>{mt(x.preco)}</small>}</span>
              </button>
            ))}
            <button type="button" role="radio" aria-checked={f.type === 'outro'} className={`prod-btn svc ${f.type === 'outro' ? 'on' : ''}`} onClick={() => setF(v => ({ ...v, type: 'outro' }))}><span>Outro</span></button>
          </div>
        </div>
        {f.type === 'outro' && <Field label="Que serviço?"><Input value={f.descricao} onChange={set('descricao')} /></Field>}
        <Field label="Matrícula"><Input className="big" value={f.matricula} onChange={set('matricula')} autoCapitalize="characters" /></Field>
        <Field label="Feito por">
          <Input value={f.feito_por} onChange={set('feito_por')} list="ff-trabalhadores" autoCapitalize="words" />
          <datalist id="ff-trabalhadores">{nomes.map(n => <option key={n} value={n} />)}</datalist>
        </Field>
        <div className="grid2">
          <Field label="Quantidade"><Input inputMode="decimal" value={f.quantidade} onChange={set('quantidade')} /></Field>
          <Field label="Valor (MT)" hint={fixo ? 'Preço da tabela' : undefined}>
            {fixo ? <Input value={n2(valor)} disabled /> : <Input inputMode="decimal" value={f.valor} onChange={set('valor')} />}
          </Field>
        </div>
        <div className="kv total"><span>Total</span><span className="num">{mt(valor)}</span></div>
        {err && <div className="note err">{err}</div>}
        <Btn big disabled={busy} onClick={save}>{busy ? 'A guardar…' : 'Registar serviço'}</Btn>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- Gás: botijas
const GAS_OPS = [
  ['troca', 'Troca', 'O cliente traz a vazia e leva uma cheia', (p) => Number(p.preco)],
  ['venda_cheia', 'Cheia nova', 'Gás + botija (sem trazer vazia)', (p) => Number(p.preco) > 0 && Number(p.preco_vasilhame) > 0 ? Number(p.preco) + Number(p.preco_vasilhame) : 0],
  ['venda_vazia', 'Vender vazia', 'Só a botija, sem gás', (p) => Number(p.preco_vasilhame)],
  ['compra_vazia', 'Comprar vazia', 'Pagas ao cliente com dinheiro da caixa', (p) => Number(p.preco_compra_vazia)],
]

function GasTab({ shift, gas, prod, refs, reload }) {
  const act = useAction()
  const botijas = refs.products.filter(p => p.activo && p.tipo === 'gas')
  const [pid, setPid] = useState(botijas[0]?.id || null)
  const [op, setOp] = useState('troca')
  const [qtd, setQtd] = useState('1')
  const [busy, setBusy] = useState(false)
  if (!botijas.length) return <Empty title="Sem botijas na tabela">O administrador regista as botijas em Configuração › Produtos e preços, com o tipo Gás.</Empty>
  const p = botijas.find(x => x.id === pid) || botijas[0]
  const opInfo = GAS_OPS.find(o => o[0] === op)
  const preco = opInfo[3](p)
  const n = Math.round(parseNum(qtd) || 0)
  const total = n * preco
  const paga = op === 'compra_vazia'
  const liquido = gas.reduce((a, m) => a + Number(m.valor), 0)
  const porBotija = botijas.map(b => {
    const ms = gas.filter(m => m.product_id === b.id)
    return { b, cheias: -ms.reduce((a, m) => a + Math.min(m.cheias, 0), 0), vazias: ms.reduce((a, m) => a + m.vazias, 0) }
  }).filter(x => x.cheias || x.vazias)

  async function registar(e) {
    e.preventDefault()
    if (!n || n <= 0 || !preco) return
    setBusy(true)
    const ok = await act(() => q(supabase.from('gas_movements').insert({ shift_id: shift.id, product_id: p.id, tipo: op, quantidade: n })),
      paga ? `Compra registada: paga ${mt(total)}` : `${opInfo[1]} registada: ${mt(total)}`)
    setBusy(false)
    if (ok) { setQtd('1'); reload() }
  }
  const apagar = (m) => confirmar(`Apagar ${GAS_TIPOS[m.tipo]}: ${m.quantidade} × ${prod[m.product_id]?.nome} (${mt(m.valor)})?`) &&
    act(() => q(supabase.from('gas_movements').delete().eq('id', m.id)), 'Apagado').then(ok => ok && reload())

  return (
    <>
      <form className="panel panel-body stack" onSubmit={registar}>
        <div className="field">
          <span>Botija</span>
          <div className="prod-pick" role="radiogroup" aria-label="Botija">
            {botijas.map(b => (
              <button type="button" key={b.id} role="radio" aria-checked={p.id === b.id} className={`prod-btn svc ${p.id === b.id ? 'on' : ''}`} onClick={() => setPid(b.id)}>
                <span>{b.nome}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Operação</span>
          <div className="gas-ops" role="radiogroup" aria-label="Operação">
            {GAS_OPS.map(([k, l, d, f]) => {
              const v = f(p)
              return (
                <button type="button" key={k} role="radio" aria-checked={op === k} className={`gas-op ${op === k ? 'on' : ''} ${k === 'compra_vazia' ? 'out' : ''}`} onClick={() => setOp(k)}>
                  <b>{l}</b><small>{d}</small><span className="num">{v ? mt(v) : 'sem preço'}</span>
                </button>
              )
            })}
          </div>
        </div>
        <Field label="Quantidade">
          <div className="stepper">
            <button type="button" aria-label="Menos" onClick={() => setQtd(String(Math.max(1, n - 1)))}>−</button>
            <Input className="big num" inputMode="numeric" value={qtd} onChange={e => setQtd(e.target.value)} aria-label="Quantidade de botijas" />
            <button type="button" aria-label="Mais" onClick={() => setQtd(String(n + 1))}>+</button>
          </div>
        </Field>
        {!preco && <div className="note warn">Esta operação ainda não tem preço para {p.nome}. Pede ao administrador para o pôr na tabela.</div>}
        {preco > 0 && <div className={`kv total ${paga ? 'neg' : ''}`}><span>{paga ? 'Pagas ao cliente' : 'O cliente paga'} · {n} × {n2(preco)}</span><span className="num">{mt(total)}</span></div>}
        <Btn big disabled={busy || !preco || n <= 0} onClick={registar}>{busy ? 'A guardar…' : paga ? 'Registar compra da vazia' : `Registar ${opInfo[1].toLowerCase()}`}</Btn>
      </form>

      {gas.length === 0 ? <Empty title="Nada registado neste turno">Regista cada troca, venda ou compra de botijas.</Empty> : (
        <section className="panel">
          <div className="panel-head"><h3>Neste turno</h3><div className="spacer" /><b className="num">{mt(liquido)}</b></div>
          {porBotija.length > 0 && <div className="panel-body muted" style={{ fontSize: 14, paddingTop: 0 }}>
            {porBotija.map(x => <div key={x.b.id}>{x.b.nome}: saíram {x.cheias} cheia{x.cheias === 1 ? '' : 's'}, {x.vazias >= 0 ? `entraram ${x.vazias}` : `saíram ${-x.vazias}`} vazia{Math.abs(x.vazias) === 1 ? '' : 's'}</div>)}
          </div>}
          <table className="t"><tbody>{gas.slice().reverse().map(m => (
            <tr key={m.id}>
              <td><b>{m.quantidade} × {prod[m.product_id]?.nome}</b><div className="muted" style={{ fontSize: 13 }}>{GAS_TIPOS[m.tipo]} · {hm(m.created_at)}</div></td>
              <td className={`right num ${Number(m.valor) < 0 ? 'neg' : ''}`}><b>{mt(m.valor)}</b></td>
              <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar(m)}>✕</button></td>
            </tr>
          ))}</tbody></table>
        </section>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Fecho
function CloseTab({ shift, readings, cash, totals, prod, hoses, reload, onClosed, switches, lastSwitch, refs, tipo, tanksToDip }) {
  const bombas = tipo === 'combustivel'
  // Gás: contagem das botijas no fecho (sem ver o que o sistema espera)
  const botijas = tipo === 'gas' ? refs.products.filter(p => p.activo && p.tipo === 'gas') : []
  const chaveGas = `ff-botijas-${shift.id}`
  const [contagem, setContagem] = useState(() => { try { return JSON.parse(localStorage.getItem(chaveGas) || '{}') } catch { return {} } })
  const setC = (id, k, v) => setContagem(x => { const n = { ...x, [id]: { ...(x[id] || {}), [k]: v } }; try { localStorage.setItem(chaveGas, JSON.stringify(n)) } catch {} return n })
  const inteiro = (v) => { const n = parseNum(v); return n != null && n >= 0 && Number.isInteger(n) ? n : null }
  const faltaContar = botijas.filter(b => inteiro(contagem[b.id]?.cheias) == null || inteiro(contagem[b.id]?.vazias) == null)
  const act = useAction()
  const [finals, setFinals] = useState(() => Object.fromEntries(readings.map(r => [r.id, r.leitura_final == null ? '' : String(r.leitura_final)])))
  const [manuais, setManuais] = useState(() => Object.fromEntries(readings.map(r => [r.id, r.manual_final == null ? '' : String(r.manual_final)])))
  // Último manual conhecido: inicial ou o da troca de tanque
  const manualMin = useMemo(() => {
    const m = Object.fromEntries(readings.map(r => [r.hose_id, Number(r.manual_inicial ?? 0)]))
    for (const sw of switches || []) for (const x of sw.switch_readings || []) if (x.leitura_manual != null) m[x.hose_id] = Math.max(m[x.hose_id] ?? 0, Number(x.leitura_manual))
    return m
  }, [readings, switches])
  const [cf, setCf] = useState({ metodo: 'numerario', tipo: 'entrada', valor: '', referencia: '', notas: '' })
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  // Vareta no fecho: guardada no telemóvel até fechar, para não se perder se a página recarregar
  const chaveVareta = `ff-vareta-${shift.id}`
  const [vareta, setVareta] = useState(() => { try { return JSON.parse(localStorage.getItem(chaveVareta) || '{}') } catch { return {} } })
  const setV = (id, v) => setVareta(x => { const n = { ...x, [id]: v }; try { localStorage.setItem(chaveVareta, JSON.stringify(n)) } catch {} return n })
  const tanquesVareta = tanksToDip || []
  const faltaVareta = tanquesVareta.filter(t => t.obrigatorio && parseNum(vareta[t.tank_id]) == null)
  const varetaMal = tanquesVareta.filter(t => { const v = parseNum(vareta[t.tank_id]); return v != null && (v < 0 || (Number(t.capacidade) > 0 && v > Number(t.capacidade))) })

  const rows = useMemo(() => readings.map(r => {
    const fin = parseNum(finals[r.id])
    const litros = fin == null ? null : fin - Number(r.leitura_inicial)
    const min = Math.max(lastSwitch[r.hose_id] ?? 0, ...(r.mudancas || []).map(c => Number(c.leitura)), Number(r.leitura_inicial))
    const man = parseNum(manuais[r.id])
    // turnos abertos antes de haver leitura manual: a primeira leitura só fica como ponto de partida
    const manLitros = man == null || r.manual_inicial == null ? null : man - Number(r.manual_inicial)
    const manBad = man != null && man < (manualMin[r.hose_id] ?? 0)
    const manDif = manLitros != null && litros != null ? manLitros - litros : null
    return { ...r, fin, litros, min, valor: valorLeitura(r, fin), bad: fin != null && fin < min, man, manLitros, manBad, manDif }
  }), [readings, finals, lastSwitch, manuais, manualMin])
  const faltaManual = rows.filter(r => r.man == null)
  const missing = rows.filter(r => r.fin == null)
  const bad = rows.filter(r => r.bad)
  const bomba = rows.reduce((a, r) => a + (r.valor || 0), 0)
  const live = { ...totals, total_bomba: bomba }
  live.total_esperado = bomba + Number(totals.total_outras) - Number(totals.total_credito)
  live.diferenca = Number(totals.total_declarado) - live.total_esperado

  async function saveReading(r) {
    const fin = parseNum(finals[r.id])
    if (fin == null || fin === Number(r.leitura_final)) return true
    if (fin < (lastSwitch[r.hose_id] ?? Number(r.leitura_inicial))) return false
    return act(() => q(supabase.from('shift_readings').update({ leitura_final: fin }).eq('id', r.id)))
  }
  async function saveManual(r) {
    const man = parseNum(manuais[r.id])
    if (man == null || man === (r.manual_final == null ? null : Number(r.manual_final))) return true
    if (man < (manualMin[r.hose_id] ?? 0)) return false
    const ok = await act(() => q(supabase.from('shift_readings').update({ manual_final: man }).eq('id', r.id)))
    if (ok) r.manual_final = man
    return ok
  }
  async function addCash(e) {
    e.preventDefault()
    const valor = parseNum(cf.valor)
    if (!valor || valor <= 0) return
    if (await act(() => q(supabase.from('cash_entries').insert({ shift_id: shift.id, metodo: cf.metodo, tipo: cf.tipo, valor, referencia: cf.referencia.trim() || null, notas: cf.notas.trim() || null })), 'Valor registado')) {
      setCf({ metodo: 'numerario', tipo: 'entrada', valor: '', referencia: '', notas: '' }); reload()
    }
  }
  const delCash = (c) => confirmar(`Apagar ${METODOS_CAIXA[c.metodo]} de ${mt(c.valor)}?`) &&
    act(() => q(supabase.from('cash_entries').delete().eq('id', c.id)), 'Apagado').then(ok => ok && reload())

  async function fechar() {
    setBusy(true)
    for (const r of readings) { if (!(await saveReading(r)) || !(await saveManual(r))) { setBusy(false); return } }
    const dips = tanquesVareta.map(t => ({ tank_id: t.tank_id, nivel: parseNum(vareta[t.tank_id]) })).filter(d => d.nivel != null)
    const counts = botijas.map(b => ({ product_id: b.id, cheias: inteiro(contagem[b.id]?.cheias), vazias: inteiro(contagem[b.id]?.vazias) }))
    const ok = await act(() => q(tipo === 'gas'
      ? supabase.rpc('close_shift_gas', { p_shift_id: shift.id, p_counts: counts })
      : tanquesVareta.length
      ? supabase.rpc('close_shift_with_dips', { p_shift_id: shift.id, p_dips: dips })
      : supabase.rpc('close_shift', { p_shift_id: shift.id })))
    setBusy(false)
    if (ok) {
      try { localStorage.removeItem(chaveVareta); localStorage.removeItem(chaveGas) } catch {}
      const s = await q(supabase.from('shifts').select('*').eq('id', shift.id).single()).catch(() => ({ ...shift, ...live }))
      onClosed(s)
    }
  }

  return (
    <>
      {bombas && <section className="stack" style={{ gap: 10 }}>
        <h2>1. Leituras finais</h2>
        <p className="muted">Escreve o que mostram o contador electrónico e o manual de cada mangueira. As vendas contam pelo electrónico.</p>
        {rows.map(r => (
          <div key={r.id} className="reading">
            <div className="row" style={{ gap: 6 }}><span className="dot" style={{ background: prod[r.product_id]?.cor }} /><b>{hoses[r.hose_id]?.codigo}</b><span className="muted">{hoses[r.hose_id]?.bomba} · {prod[r.product_id]?.nome} · {n2(precoActual(r))} MT/L</span></div>
            {r.mudancas?.map(c => <div key={c.id} className="note" style={{ padding: '6px 10px', fontSize: 13 }}>Preço mudou às {hm(c.feito_em)}: {n2(c.preco_antes)} → {n2(c.preco_depois)} MT/L. Contador nesse momento: <b className="num">{n2(c.leitura)}</b></div>)}
            <div className="row between"><span className="muted">Electrónico inicial</span><Meter value={r.leitura_inicial} size="sm" /></div>
            <Field label={`Electrónico final ${hoses[r.hose_id]?.codigo}`}>
              <Input className="big num" inputMode="decimal" value={finals[r.id]} placeholder={n2(r.leitura_inicial)}
                onChange={e => setFinals(x => ({ ...x, [r.id]: e.target.value }))} onBlur={() => saveReading(r)} />
            </Field>
            {lastSwitch[r.hose_id] != null && <div className="row between"><span className="muted">Na troca de tanque</span><Meter value={lastSwitch[r.hose_id]} size="sm" /></div>}
            {r.bad ? <div className="note err">A leitura final não pode ser menor que {n2(r.min)}{r.min > Number(r.leitura_inicial) ? ' (contador na troca de tanque ou na mudança de preço)' : ' (inicial)'}.</div>
              : r.litros != null && <div className="row between"><span>{lt(r.litros)}</span><b className="num">{mt(r.valor)}</b></div>}
            <div className="manual-box">
              {r.manual_inicial == null
                ? <span className="muted" style={{ fontSize: 13 }}>Primeira leitura manual desta mangueira: fica como ponto de partida para o próximo turno.</span>
                : <div className="row between"><span className="muted">Manual inicial</span><span className="num muted">{n2(r.manual_inicial)}</span></div>}
              <Field label={`Manual final ${hoses[r.hose_id]?.codigo}`}>
                <Input className="num" inputMode="decimal" value={manuais[r.id]} placeholder={n2(manualMin[r.hose_id] ?? 0)}
                  onChange={e => setManuais(x => ({ ...x, [r.id]: e.target.value }))} onBlur={() => saveManual(r)} />
              </Field>
              {r.manBad ? <div className="note err">A leitura manual não pode ser menor que {n2(manualMin[r.hose_id] ?? 0)}.</div>
                : r.manLitros != null && <div className="row between" style={{ fontSize: 14 }}>
                    <span>Manual: {lt(r.manLitros)}</span>
                    {r.manDif != null && <span className={Math.abs(r.manDif) > 0.5 ? 'warn-txt' : 'muted'}>{Math.abs(r.manDif) <= 0.5 ? 'igual ao electrónico' : `${r.manDif > 0 ? '+' : '−'}${lt(Math.abs(r.manDif))} que o electrónico`}</span>}
                  </div>}
            </div>
          </div>
        ))}
      </section>}
      {switches.length > 0 && (
        <div className="note">{switches.length === 1 ? 'Houve 1 troca de tanque' : `Houve ${switches.length} trocas de tanque`} neste turno: {switches.map(sw => `${hm(sw.feito_em)} ${refs.tanks.find(t => t.id === sw.tank_from)?.nome || '—'} → ${refs.tanks.find(t => t.id === sw.tank_to)?.nome}`).join('; ')}.</div>
      )}

      {tanquesVareta.length > 0 && (
        <section className="stack" style={{ gap: 10 }}>
          <h2>2. Vareta dos tanques</h2>
          <p className="muted">Mede cada tanque com a vareta e escreve os litros. Os tanques a trabalhar são obrigatórios.</p>
          {tanquesVareta.map(t => {
            const v = parseNum(vareta[t.tank_id])
            const mal = varetaMal.includes(t)
            return (
              <div key={t.tank_id} className="reading">
                <div className="row between">
                  <div className="row" style={{ gap: 8 }}><span className="dot" style={{ background: prod[t.product_id]?.cor }} /><b>{t.nome}</b><span className="muted">{prod[t.product_id]?.nome}</span></div>
                  {t.obrigatorio ? <span className="tag validado">A trabalhar</span> : <span className="tag">Parado · opcional</span>}
                </div>
                <Field label={`Vareta ${t.nome} (L)`} hint={Number(t.capacidade) > 0 ? `Capacidade ${lt(t.capacidade)}` : undefined}>
                  <Input className="big" inputMode="decimal" value={vareta[t.tank_id] ?? ''} onChange={e => setV(t.tank_id, e.target.value)} placeholder="0" />
                </Field>
                {mal && <div className="note err">Tem de estar entre 0 e {lt(t.capacidade)}.</div>}
                {v == null && t.obrigatorio && <span className="muted" style={{ fontSize: 13 }}>Por medir</span>}
              </div>
            )
          })}
        </section>
      )}

      {botijas.length > 0 && (
        <section className="stack" style={{ gap: 10 }}>
          <h2>1. Contagem das botijas</h2>
          <p className="muted">Conta as botijas que estão na loja agora: as cheias e as vazias de cada tamanho.</p>
          {botijas.map(b => (
            <div key={b.id} className="reading">
              <b>{b.nome}</b>
              <div className="grid2">
                <Field label={`Cheias ${b.nome}`}><Input className="big num" inputMode="numeric" value={contagem[b.id]?.cheias ?? ''} onChange={e => setC(b.id, 'cheias', e.target.value)} placeholder="0" /></Field>
                <Field label={`Vazias ${b.nome}`}><Input className="big num" inputMode="numeric" value={contagem[b.id]?.vazias ?? ''} onChange={e => setC(b.id, 'vazias', e.target.value)} placeholder="0" /></Field>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="stack" style={{ gap: 10 }}>
        <h2>{bombas ? (tanquesVareta.length ? '3. ' : '2. ') : botijas.length ? '2. ' : '1. '}Valores entregues</h2>
        <p className="muted">Numerário, M-Pesa, e-Mola, POS e Go Fuel recebidos, e despesas pagas com dinheiro da caixa.</p>
        <form className="panel panel-body stack" onSubmit={addCash}>
          <div className="grid2">
            <Field label="Forma"><Select value={cf.metodo} onChange={e => setCf(x => ({ ...x, metodo: e.target.value }))}>{Object.entries(METODOS_CAIXA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Tipo"><Select value={cf.tipo} onChange={e => setCf(x => ({ ...x, tipo: e.target.value }))}><option value="entrada">Recebido</option><option value="despesa">Despesa paga</option></Select></Field>
          </div>
          <Field label="Valor (MT)"><Input className="big" inputMode="decimal" value={cf.valor} onChange={e => setCf(x => ({ ...x, valor: e.target.value }))} /></Field>
          <div className="grid2">
            <Field label="Referência"><Input value={cf.referencia} onChange={e => setCf(x => ({ ...x, referencia: e.target.value }))} /></Field>
            <Field label="Notas"><Input value={cf.notas} onChange={e => setCf(x => ({ ...x, notas: e.target.value }))} /></Field>
          </div>
          <button className="btn">Adicionar valor</button>
        </form>
        <div className="panel panel-body"><CashList cash={cash} onDelete={delCash} /></div>
      </section>

      <section className="stack" style={{ gap: 10 }}>
        <h2>{bombas ? (tanquesVareta.length ? '4. ' : '3. ') : botijas.length ? '3. ' : '2. '}Resumo</h2>
        <div className="panel panel-body"><ShiftTotals totals={live} tipo={tipo} /></div>
      </section>

      <div className="op-foot"><div>
        <Btn big disabled={busy || missing.length > 0 || bad.length > 0 || (bombas && (faltaManual.length > 0 || rows.some(r => r.manBad))) || faltaVareta.length > 0 || varetaMal.length > 0 || faltaContar.length > 0} onClick={() => setConfirm(true)}>
          {missing.length ? `Falta a leitura de ${missing.length} mangueira${missing.length > 1 ? 's' : ''}` : bombas && faltaManual.length ? `Falta a leitura manual de ${faltaManual.length} mangueira${faltaManual.length > 1 ? 's' : ''}` : faltaVareta.length ? `Falta a vareta de ${faltaVareta.length} tanque${faltaVareta.length > 1 ? 's' : ''}` : faltaContar.length ? `Falta contar: ${faltaContar.map(b => b.nome).join(', ')}` : 'Fechar turno'}
        </Btn>
      </div></div>

      {confirm && (
        <Modal title="Fechar o turno?" onClose={() => setConfirm(false)} footer={<>
          <Btn variant="secondary" onClick={() => setConfirm(false)}>Voltar</Btn>
          <Btn disabled={busy} onClick={fechar}>{busy ? 'A fechar…' : 'Confirmar e fechar'}</Btn>
        </>}>
          <div className="stack">
            <ShiftTotals totals={live} tipo={tipo} />
            <p className="muted">Depois de fechar não podes alterar este turno.{bombas ? ' Os contadores finais passam a ser os iniciais do próximo turno.' : ''}</p>
          </div>
        </Modal>
      )}
    </>
  )
}

function ClosedScreen({ shift, side, tipo, onOk }) {
  const d = Number(shift.diferenca)
  return (
    <div className="op-body" style={{ justifyContent: 'center' }}>
      <div className="stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <div className="done-badge"><Icon name="check" size={36} /></div>
        <h1>Turno #{shift.id} fechado</h1>
        {side && <b>{side}</b>}
        <p className="muted">{dt(shift.aberto_em)} · {duration(shift.aberto_em, shift.fechado_em)}</p>
      </div>
      <div className="panel panel-body"><ShiftTotals totals={shift} tipo={tipo} /></div>
      {d < 0 && <div className="note err">Falta {mt(-d)}. Fala com o gerente.</div>}
      <Btn big onClick={onOk}>Terminar</Btn>
    </div>
  )
}
