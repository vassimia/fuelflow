import { useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getProducts, getProfiles, byId, GAS_TIPOS } from '../lib/refs.js'
import { mt, n2, dtt, today, parseNum, addDays } from '../lib/format.js'
import { Btn, Field, Input, Select, FormModal, Loading, ErrorNote, Empty, Tag, useAction, confirmar } from './ui.jsx'

// Stock de botijas, entradas do fornecedor, ajustes e contagens do fecho.
// Usado no admin (Tanques e stock) e pelo subgerente (Recepção › Gás).

const sinal = (n) => (n > 0 ? `+${n}` : String(n))

export function useGasData({ admin }) {
  return useData(async () => {
    const since = addDays(today(), -60)
    const mq = supabase.from('gas_movements').select('*').gte('data', since).order('created_at', { ascending: false }).limit(admin ? 400 : 20)
    const [products, stock, moves, counts, profiles] = await Promise.all([
      getProducts(),
      q(supabase.rpc('gas_stock')),
      q(admin ? mq : mq.in('tipo', ['entrada_troca', 'entrada_nova'])),
      admin ? q(supabase.from('gas_counts').select('*, shifts(operador_id, fechado_em)').order('created_at', { ascending: false }).limit(60)) : [],
      admin ? getProfiles() : [],
    ])
    return { products, botijas: products.filter(p => p.tipo === 'gas'), prod: byId(products), stock, moves, counts, profiles: byId(profiles) }
  })
}

export function GasStockCards({ stock }) {
  if (!stock.length) return <Empty title="Sem botijas registadas">O administrador regista cada tamanho de botija em Configuração › Produtos e preços, com o tipo Gás.</Empty>
  return (
    <div className="gas-stock">
      {stock.map(s => (
        <div key={s.product_id} className="gas-card">
          <b>{s.nome}</b>
          <div className="row between"><span className="muted">Cheias</span><b className={`num big-n ${Number(s.cheias) < 0 ? 'neg' : ''}`}>{s.cheias}</b></div>
          <div className="row between"><span className="muted">Vazias</span><b className={`num big-n ${Number(s.vazias) < 0 ? 'neg' : ''}`}>{s.vazias}</b></div>
        </div>
      ))}
    </div>
  )
}

// Entrada do fornecedor: troca (deixa cheias, leva vazias) ou botijas novas
export function GasEntryFields({ botijas, f, setF }) {
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  return (
    <>
      <Field label="Botija"><Select value={f.product_id} onChange={set('product_id')}>{botijas.map(b => <option key={b.id} value={b.id}>{b.nome}</option>)}</Select></Field>
      <div className="field">
        <span>Tipo de entrada</span>
        <div className="row" role="radiogroup" aria-label="Tipo de entrada" style={{ flexWrap: 'wrap' }}>
          <label className="check"><input type="radio" name="gas-entrada" checked={f.tipo === 'entrada_troca'} onChange={() => setF(x => ({ ...x, tipo: 'entrada_troca' }))} />Troca: deixa cheias e leva vazias</label>
          <label className="check"><input type="radio" name="gas-entrada" checked={f.tipo === 'entrada_nova'} onChange={() => setF(x => ({ ...x, tipo: 'entrada_nova' }))} />Botijas novas (não leva vazias)</label>
        </div>
      </div>
      <div className="grid2">
        <Field label="Quantidade de botijas cheias"><Input className="big num" inputMode="numeric" value={f.quantidade} onChange={set('quantidade')} /></Field>
        <Field label="Nº da factura"><Input value={f.factura} onChange={set('factura')} /></Field>
      </div>
      <Field label="Notas (opcional)"><Input value={f.notas} onChange={set('notas')} /></Field>
    </>
  )
}
export const entradaVazia = (botijas) => ({ product_id: botijas[0]?.id || '', tipo: 'entrada_troca', quantidade: '', factura: '', notas: '' })
export async function gravarEntrada(f) {
  const n = parseNum(f.quantidade)
  if (!n || n <= 0 || !Number.isInteger(n)) throw new Error('Indica quantas botijas cheias entraram.')
  if (!f.factura.trim()) throw new Error('Escreve o nº da factura do fornecedor.')
  await q(supabase.from('gas_movements').insert({ product_id: Number(f.product_id), tipo: f.tipo, quantidade: n, factura: f.factura.trim(), notas: f.notas.trim() || null }))
  return f.tipo === 'entrada_troca' ? `Entrada registada: +${n} cheias, −${n} vazias` : `Entrada registada: +${n} cheias`
}

function EntryModal({ botijas, onClose, onSaved }) {
  const [f, setF] = useState(() => entradaVazia(botijas))
  return (
    <FormModal title="Entrada de gás do fornecedor" onClose={onClose} submitLabel="Registar entrada" onSubmit={async () => { const m = await gravarEntrada(f); onSaved(); return m }}>
      <GasEntryFields botijas={botijas} f={f} setF={setF} />
    </FormModal>
  )
}

// Ajuste: põe o stock igual ao que foi contado (ou corrige)
function AjusteModal({ botijas, stock, onClose, onSaved }) {
  const st = Object.fromEntries(stock.map(s => [s.product_id, s]))
  const [pid, setPid] = useState(botijas[0]?.id || '')
  const [cheias, setCheias] = useState(''), [vazias, setVazias] = useState(''), [notas, setNotas] = useState('')
  const cur = st[pid] || { cheias: 0, vazias: 0 }
  const c = parseNum(cheias), v = parseNum(vazias)
  const dc = c == null ? 0 : c - Number(cur.cheias), dv = v == null ? 0 : v - Number(cur.vazias)
  async function save() {
    if ((c != null && (c < 0 || !Number.isInteger(c))) || (v != null && (v < 0 || !Number.isInteger(v)))) throw new Error('Escreve números inteiros, zero ou mais.')
    if (!dc && !dv) throw new Error('O stock já está assim. Nada a ajustar.')
    if (!notas.trim()) throw new Error('Escreve o motivo do ajuste.')
    await q(supabase.from('gas_movements').insert({ product_id: Number(pid), tipo: 'ajuste', cheias: dc, vazias: dv, notas: notas.trim() }))
    onSaved()
    return 'Stock ajustado'
  }
  return (
    <FormModal title="Ajustar stock de botijas" onClose={onClose} submitLabel="Guardar ajuste" onSubmit={save}>
      <p className="muted">Escreve quantas botijas há de facto. A diferença para o sistema fica registada com o motivo.</p>
      <Field label="Botija"><Select value={pid} onChange={e => setPid(e.target.value)}>{botijas.map(b => <option key={b.id} value={b.id}>{b.nome}</option>)}</Select></Field>
      <div className="grid2">
        <Field label="Cheias contadas" hint={`No sistema: ${cur.cheias}`}><Input className="num" inputMode="numeric" value={cheias} onChange={e => setCheias(e.target.value)} /></Field>
        <Field label="Vazias contadas" hint={`No sistema: ${cur.vazias}`}><Input className="num" inputMode="numeric" value={vazias} onChange={e => setVazias(e.target.value)} /></Field>
      </div>
      {(dc !== 0 || dv !== 0) && <div className="note">Ajuste: cheias {sinal(dc)}, vazias {sinal(dv)}</div>}
      <Field label="Motivo"><Input value={notas} onChange={e => setNotas(e.target.value)} placeholder="Contagem inicial, botija danificada…" /></Field>
    </FormModal>
  )
}

export function GasMovesTable({ moves, prod, profiles, onDelete }) {
  if (!moves.length) return <Empty title="Sem movimentos">As entradas, vendas e ajustes de botijas aparecem aqui.</Empty>
  return (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Quando</th><th>Botija</th><th>Movimento</th><th className="right">Qtd.</th><th className="right">Cheias</th><th className="right">Vazias</th><th className="right">Valor</th><th>Detalhe</th>{onDelete && <th />}</tr></thead>
      <tbody>{moves.map(m => (
        <tr key={m.id}>
          <td className="muted">{dtt(m.created_at)}</td>
          <td><b>{prod[m.product_id]?.nome}</b></td>
          <td>{GAS_TIPOS[m.tipo]}</td>
          <td className="right num">{m.quantidade || ''}</td>
          <td className={`right num ${m.cheias < 0 ? 'neg' : m.cheias > 0 ? 'pos' : 'muted'}`}>{m.cheias ? sinal(m.cheias) : '–'}</td>
          <td className={`right num ${m.vazias < 0 ? 'neg' : m.vazias > 0 ? 'pos' : 'muted'}`}>{m.vazias ? sinal(m.vazias) : '–'}</td>
          <td className={`right num ${Number(m.valor) < 0 ? 'neg' : ''}`}>{Number(m.valor) ? mt(m.valor) : m.custo_unit ? <span className="muted">compra {mt(m.custo_unit * m.quantidade)}</span> : '–'}</td>
          <td className="muted" style={{ fontSize: 13 }}>{[m.shift_id && `Turno #${m.shift_id}`, m.factura && `Factura ${m.factura}`, m.notas, profiles?.[m.created_by]?.nome].filter(Boolean).join(' · ')}</td>
          {onDelete && <td className="right">{!m.shift_id && <button className="x" aria-label="Apagar" onClick={() => onDelete(m)}>✕</button>}</td>}
        </tr>
      ))}</tbody>
    </table></div>
  )
}

export function GasCountsTable({ counts, prod, profiles }) {
  if (!counts.length) return <Empty title="Sem contagens">Cada fecho do turno do gás fica aqui: o que o caixa contou e o que o sistema esperava.</Empty>
  return (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Fecho</th><th>Botija</th><th className="right">Cheias contadas</th><th className="right">Sistema</th><th className="right">Dif.</th><th className="right">Vazias contadas</th><th className="right">Sistema</th><th className="right">Dif.</th></tr></thead>
      <tbody>{counts.map(c => (
        <tr key={c.id}>
          <td><a href={`#/turnos/${c.shift_id}`}>Turno #{c.shift_id}</a><div className="muted" style={{ fontSize: 12 }}>{dtt(c.shifts?.fechado_em || c.created_at)} · {profiles[c.shifts?.operador_id]?.nome || ''}</div></td>
          <td><b>{prod[c.product_id]?.nome}</b></td>
          <td className="right num">{c.cheias_contadas}</td><td className="right num muted">{c.cheias_sistema}</td>
          <td className="right">{c.dif_cheias ? <Tag kind="red">{sinal(c.dif_cheias)}</Tag> : <span className="pos">certo</span>}</td>
          <td className="right num">{c.vazias_contadas}</td><td className="right num muted">{c.vazias_sistema}</td>
          <td className="right">{c.dif_vazias ? <Tag kind="red">{sinal(c.dif_vazias)}</Tag> : <span className="pos">certo</span>}</td>
        </tr>
      ))}</tbody>
    </table></div>
  )
}

// Painel completo para o admin
export function GasAdmin() {
  const act = useAction()
  const [modal, setModal] = useState(null)
  const [tab, setTab] = useState('mov')
  const { data, loading, error, reload } = useGasData({ admin: true })
  if (loading && !data) return <section className="panel"><Loading /></section>
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const { botijas, stock, moves, counts, prod, profiles } = data
  const activas = botijas.filter(b => b.activo)
  const difs = counts.filter(c => c.dif_cheias || c.dif_vazias)
  const apagar = (m) => confirmar(`Apagar ${GAS_TIPOS[m.tipo]} de ${prod[m.product_id]?.nome}? O stock volta atrás.`) &&
    act(() => q(supabase.from('gas_movements').delete().eq('id', m.id)), 'Movimento apagado').then(ok => ok && reload())
  return (
    <section className="panel">
      <div className="panel-head"><h3>Botijas de gás</h3><div className="spacer" />
        <Btn small variant="secondary" disabled={!activas.length} onClick={() => setModal('ajuste')}>Ajustar stock</Btn>
        <Btn small icon="plus" disabled={!activas.length} onClick={() => setModal('entrada')}>Entrada do fornecedor</Btn>
      </div>
      <div className="panel-body stack">
        <GasStockCards stock={stock} />
        <div className="tabs">
          <button className={`tab ${tab === 'mov' ? 'on' : ''}`} onClick={() => setTab('mov')}>Movimentos (60 dias)</button>
          <button className={`tab ${tab === 'cont' ? 'on' : ''}`} onClick={() => setTab('cont')}>Contagens no fecho{difs.length > 0 && <span className="tag red" style={{ marginLeft: 6 }}>{difs.length} com diferença</span>}</button>
        </div>
        {tab === 'mov' ? <GasMovesTable moves={moves} prod={prod} profiles={profiles} onDelete={apagar} /> : <GasCountsTable counts={counts} prod={prod} profiles={profiles} />}
      </div>
      {modal === 'entrada' && <EntryModal botijas={activas} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'ajuste' && <AjusteModal botijas={activas} stock={stock} onClose={() => setModal(null)} onSaved={reload} />}
    </section>
  )
}
