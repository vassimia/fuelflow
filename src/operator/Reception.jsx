import { useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getTanks, getProducts, getSides, byId } from '../lib/refs.js'
import { lt, n2, dtt, parseNum } from '../lib/format.js'
import { Btn, Field, Input, Textarea, Icon, Loading, ErrorNote, Empty, useAction, useToast } from '../components/ui.jsx'
import TankBar from '../components/TankBar.jsx'
import { useGasData, GasStockCards, GasEntryFields, entradaVazia, gravarEntrada } from '../components/Gas.jsx'
import { GAS_TIPOS } from '../lib/refs.js'

// Recepção de combustível (descarga do camião), feita pelo subgerente no telemóvel.
// Vareta antes e depois: os litros que entraram comparam-se com os litros da guia.
export default function Reception({ onBack }) {
  const prods = useData(() => getProducts(), [])
  const temGas = (prods.data || []).some(p => p.tipo === 'gas' && p.activo)
  const [modo, setModo] = useState('fuel')
  const seg = temGas && (
    <div className="seg" role="tablist" aria-label="Tipo de recepção">
      <button role="tab" aria-selected={modo === 'fuel'} className={modo === 'fuel' ? 'on' : ''} onClick={() => setModo('fuel')}>Combustível</button>
      <button role="tab" aria-selected={modo === 'gas'} className={modo === 'gas' ? 'on' : ''} onClick={() => setModo('gas')}>Gás (botijas)</button>
    </div>
  )
  return modo === 'gas' && temGas ? <GasReception onBack={onBack} seg={seg} /> : <FuelReception onBack={onBack} seg={seg} />
}

// Entrada de botijas do fornecedor de gás
function GasReception({ onBack, seg }) {
  const act = useAction()
  const toast = useToast()
  const { data, loading, error, reload } = useGasData({ admin: false })
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  if (loading && !data) return <Loading />
  if (error) return <div className="op-body"><ErrorNote error={error} onRetry={reload} /></div>
  const botijas = data.botijas.filter(b => b.activo)
  const form = f || entradaVazia(botijas)
  async function registar() {
    setBusy(true)
    const ok = await act(() => gravarEntrada(form))
    setBusy(false)
    if (ok) { toast(ok); setF(null); window.scrollTo(0, 0); reload() }
  }
  return (
    <>
      <div className="op-body">
        {seg}
        <div className="op-title row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}><h1>Entrada de gás</h1><p className="muted">Regista as botijas cheias que o fornecedor deixou e as vazias que levou.</p></div>
          {onBack && <Btn small variant="secondary" icon="back" onClick={onBack}>Turnos</Btn>}
        </div>
        <section className="stack" style={{ gap: 10 }}>
          <h2>Stock agora</h2>
          <GasStockCards stock={data.stock} />
        </section>
        {botijas.length > 0 && <section className="stack" style={{ gap: 10 }}>
          <h2>Nova entrada</h2>
          <GasEntryFields botijas={botijas} f={form} setF={(fn) => setF(typeof fn === 'function' ? fn(form) : fn)} />
        </section>}
        <section className="panel" style={{ marginTop: 8 }}>
          <div className="panel-head"><h3>Últimas entradas</h3></div>
          {data.moves.length === 0 ? <div className="panel-body muted">Ainda sem entradas.</div> : (
            <table className="t"><tbody>{data.moves.map(m => (
              <tr key={m.id}>
                <td><b>{m.quantidade} × {data.prod[m.product_id]?.nome}</b><div className="muted" style={{ fontSize: 13 }}>{GAS_TIPOS[m.tipo]} · {dtt(m.created_at)}{m.factura ? ` · Factura ${m.factura}` : ''}</div></td>
              </tr>
            ))}</tbody></table>
          )}
        </section>
      </div>
      {botijas.length > 0 && <div className="op-foot"><div>
        <Btn big icon="check" disabled={busy} onClick={registar}>{busy ? 'A registar…' : 'Registar entrada'}</Btn>
      </div></div>}
    </>
  )
}

function FuelReception({ onBack, seg }) {
  const act = useAction()
  const { data, loading, error, reload } = useData(async () => {
    const [tanks, products, sides, recent] = await Promise.all([
      getTanks(), getProducts(), getSides(),
      q(supabase.from('tank_deliveries').select('*').order('created_at', { ascending: false }).limit(10)),
    ])
    return { tanks, products: byId(products), sides, recent }
  })
  const vazio = { tank_id: null, guia: '', fornecedor: 'Petromoc', quantidade: '', antes: '', depois: '', notas: '' }
  const [f, setF] = useState(vazio)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))

  if (loading && !data) return <Loading />
  if (error) return <div className="op-body"><ErrorNote error={error} onRetry={reload} /></div>

  const sidesFuel = data.sides.filter(s => s.tipo === 'combustivel' && s.activo)
  const tanks = data.tanks.filter(t => t.activo)
  const tk = byId(data.tanks)
  const tank = tk[f.tank_id]
  const guia = parseNum(f.quantidade)
  const antes = parseNum(f.antes), depois = parseNum(f.depois)
  const entrou = antes != null && depois != null ? depois - antes : null
  const dif = entrou != null && guia ? entrou - guia : null
  const cabe = tank && Number(tank.capacidade) > 0 ? Number(tank.capacidade) - Number(tank.nivel_actual) : null

  async function registar() {
    setBusy(true)
    const ok = await act(() => q(supabase.rpc('register_delivery', {
      p_tank_id: f.tank_id, p_quantidade: guia, p_guia: f.guia, p_fornecedor: f.fornecedor,
      p_nivel_antes: antes, p_nivel_depois: depois, p_notas: f.notas,
    })), `Recepção registada: ${lt(guia)} em ${tank?.nome}`)
    setBusy(false)
    if (ok) { setF(vazio); window.scrollTo(0, 0); reload() }
  }

  return (
    <>
      <div className="op-body">
        {seg}
        <div className="op-title row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}><h1>Recepção de combustível</h1><p className="muted">Regista cada descarga do camião cisterna no tanque onde foi feita.</p></div>
          {onBack && <Btn small variant="secondary" icon="back" onClick={onBack}>Turnos</Btn>}
        </div>

        <section className="stack" style={{ gap: 10 }}>
          <h2>1. Tanque</h2>
          {tanks.length === 0 ? <Empty title="Sem tanques registados">O administrador tem de registar os tanques primeiro.</Empty> :
            sidesFuel.map(side => {
              const ts = tanks.filter(t => t.side_id === side.id)
              if (!ts.length) return null
              return (
                <div key={side.id} className="stack" style={{ gap: 8 }}>
                  <b className="muted">{side.nome}</b>
                  <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label={`Tanques do ${side.nome}`}>
                    {ts.map(t => (
                      <label key={t.id} className={`tank-pick ${f.tank_id === t.id ? 'on' : ''}`}>
                        <input type="radio" name="tanque" checked={f.tank_id === t.id} onChange={() => setF(x => ({ ...x, tank_id: t.id }))} />
                        <TankBar tank={t} product={data.products[t.product_id]} />
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
        </section>

        {tank && (
          <>
            <section className="stack" style={{ gap: 10 }}>
              <h2>2. Factura</h2>
              <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <Field label="Nº da factura Petromoc"><Input value={f.guia} onChange={set('guia')} autoCapitalize="characters" /></Field>
                <Field label="Fornecedor"><Input value={f.fornecedor} onChange={set('fornecedor')} /></Field>
              </div>
              <Field label="Litros na factura" hint={cabe != null ? `Cabem cerca de ${lt(cabe)} neste tanque.` : undefined}>
                <Input className="big" value={f.quantidade} onChange={set('quantidade')} inputMode="decimal" placeholder="0" />
              </Field>
              {cabe != null && guia > cabe && <div className="note warn">A factura tem mais litros do que cabem no tanque segundo o sistema. Confirma o tanque e a medição.</div>}
            </section>

            <section className="stack" style={{ gap: 10 }}>
              <h2>3. Vareta</h2>
              <p className="muted">Mede o tanque antes de descarregar e depois de o camião terminar.</p>
              <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <Field label="Antes (L)" hint={`Sistema: ${lt(tank.nivel_actual)}`}><Input className="big" value={f.antes} onChange={set('antes')} inputMode="decimal" placeholder="0" /></Field>
                <Field label="Depois (L)"><Input className="big" value={f.depois} onChange={set('depois')} inputMode="decimal" placeholder="0" /></Field>
              </div>
              {entrou != null && (
                <div className="panel panel-body" style={{ padding: 14 }}>
                  <div className="kv"><span>Entraram no tanque (vareta)</span><b className="num">{lt(entrou)}</b></div>
                  <div className="kv"><span>Litros na factura</span><b className="num">{guia ? lt(guia) : '—'}</b></div>
                  {dif != null && (
                    <div className={`kv total ${dif < -0.5 ? 'neg' : dif > 0.5 ? 'pos' : ''}`}>
                      <span>{Math.abs(dif) <= 0.5 ? 'Certo' : dif < 0 ? 'Faltam' : 'A mais'}</span>
                      <span className="num">{Math.abs(dif) <= 0.5 ? '0 L' : lt(Math.abs(dif))}</span>
                    </div>
                  )}
                </div>
              )}
              {dif != null && dif < -0.5 && <div className="note err">Entrou menos do que diz a factura. Confirma a medição e anota nas notas antes de assinar.</div>}
              <Field label="Notas"><Textarea value={f.notas} onChange={set('notas')} placeholder="Matrícula do camião, motorista, observações…" /></Field>
            </section>
          </>
        )}

        <section className="panel" style={{ marginTop: 8 }}>
          <div className="panel-head"><h3>Últimas recepções</h3></div>
          {data.recent.length === 0 ? <div className="panel-body muted">Ainda sem recepções.</div> : (
            <table className="t"><tbody>{data.recent.map(d => {
              const e = d.nivel_antes != null && d.nivel_depois != null ? Number(d.nivel_depois) - Number(d.nivel_antes) : null
              const df = e != null ? e - Number(d.quantidade) : null
              return (
                <tr key={d.id}>
                  <td><b>{tk[d.tank_id]?.nome}</b><div className="muted" style={{ fontSize: 13 }}>{dtt(d.created_at)}{d.guia ? ` · Factura ${d.guia}` : ''}</div></td>
                  <td className="right num"><b>{lt(d.quantidade)}</b>{df != null && <div className={Math.abs(df) <= 0.5 ? 'muted' : df < 0 ? 'neg' : 'pos'} style={{ fontSize: 13 }}>{Math.abs(df) <= 0.5 ? 'vareta certa' : `${df < 0 ? '−' : '+'}${n2(Math.abs(df))} L na vareta`}</div>}</td>
                </tr>
              )
            })}</tbody></table>
          )}
        </section>
      </div>
      {tank && (
        <div className="op-foot"><div>
          <Btn big icon="check" disabled={busy || !guia || guia <= 0} onClick={registar}>{busy ? 'A registar…' : guia ? `Registar ${lt(guia)} no ${tank.nome}` : 'Escreve os litros da factura'}</Btn>
        </div></div>
      )}
    </>
  )
}
