import { useState } from 'react'
import { supabase, signupClient, q, traduzErro } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getProducts, getTanks, getHoses, getProfiles, getSettings, getSides, getServiceTypes, TIPOS_AREA, byId } from '../lib/refs.js'
import { mt, n2, dtt, parseNum, TIPOS_PRODUTO } from '../lib/format.js'
import { descarregarCopia, ultimaCopia, TABELAS } from '../lib/backup.js'
import { PageHead, Loading, ErrorNote, Empty, Btn, Field, Input, Select, Textarea, FormModal, Tag, Meter, useAction, confirmar } from '../components/ui.jsx'

const TABS = [['empresa', 'Empresa'], ['produtos', 'Produtos e preços'], ['mangueiras', 'Bombas e mangueiras'], ['areas', 'Áreas e serviços'], ['utilizadores', 'Utilizadores'], ['copia', 'Cópia de segurança'], ['conta', 'A minha conta']]

export default function Settings({ profile, tab = 'empresa', go }) {
  const current = TABS.some(([k]) => k === tab) ? tab : 'empresa'
  return (
    <div className="stack">
      <PageHead title="Configuração" />
      <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={`tab ${current === k ? 'on' : ''}`} onClick={() => go('config/' + k)}>{l}</button>)}</div>
      {current === 'empresa' && <Company />}
      {current === 'produtos' && <Products />}
      {current === 'mangueiras' && <Hoses />}
      {current === 'utilizadores' && <Users profile={profile} />}
      {current === 'areas' && <AreasServices />}
      {current === 'copia' && <Backup />}
      {current === 'conta' && <MyAccount profile={profile} />}
    </div>
  )
}

// ---------------------------------------------------------------- Empresa
function Company() {
  const act = useAction()
  const { data, loading, error, reload } = useData(getSettings)
  const [f, setF] = useState(null)
  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const v = f || data || {}
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    const { empresa, nuit, endereco, contacto, email, dados_bancarios, rodape } = v
    const tol = parseNum(v.tolerancia_vareta)
    const tolerancia_vareta = tol == null || tol < 0 ? 50 : tol
    const tm = parseNum(v.tolerancia_manual)
    const tolerancia_manual = tm == null || tm < 0 ? 2 : tm
    if (await act(() => q(supabase.from('app_settings').update({ empresa, nuit, endereco, contacto, email, dados_bancarios, rodape, tolerancia_vareta, tolerancia_manual, updated_at: new Date().toISOString() }).eq('id', 1)), 'Dados da empresa guardados')) { setF(null); reload() }
  }
  return (
    <form className="panel panel-body stack" style={{ maxWidth: 640 }} onSubmit={save}>
      <p className="muted">Aparecem no cabeçalho dos resumos de consumo e extratos.</p>
      <Field label="Nome da empresa"><Input value={v.empresa || ''} onChange={set('empresa')} /></Field>
      <div className="grid2">
        <Field label="NUIT"><Input value={v.nuit || ''} onChange={set('nuit')} /></Field>
        <Field label="Contacto"><Input value={v.contacto || ''} onChange={set('contacto')} /></Field>
      </div>
      <Field label="Morada"><Input value={v.endereco || ''} onChange={set('endereco')} /></Field>
      <Field label="Email"><Input value={v.email || ''} onChange={set('email')} /></Field>
      <Field label="Dados bancários para pagamento" hint="Uma conta por linha (banco, nº de conta, NIB)"><Textarea value={v.dados_bancarios || ''} onChange={set('dados_bancarios')} /></Field>
      <Field label="Rodapé dos resumos e extratos"><Input value={v.rodape || ''} onChange={set('rodape')} /></Field>
      <Field label="Tolerância da vareta (L)" hint="Diferença entre a vareta e o sistema a partir da qual a medição fica a vermelho e aparece um aviso no painel.">
        <Input value={v.tolerancia_vareta ?? 50} onChange={set('tolerancia_vareta')} inputMode="decimal" style={{ maxWidth: 160 }} />
      </Field>
      <Field label="Tolerância manual / electrónico (L por mangueira)" hint="Se os litros do contador manual e do electrónico de uma mangueira diferirem mais do que isto num turno, aparece um aviso.">
        <Input value={v.tolerancia_manual ?? 2} onChange={set('tolerancia_manual')} inputMode="decimal" style={{ maxWidth: 160 }} />
      </Field>
      <div><button className="btn" disabled={!f}>Guardar</button></div>
    </form>
  )
}

// ---------------------------------------------------------------- Produtos
function Products() {
  const [modal, setModal] = useState(null)
  const { data, loading, error, reload } = useData(async () => {
    const [products, history, costs] = await Promise.all([getProducts(), q(supabase.from('price_history').select('*').order('alterado_em', { ascending: false }).limit(50)),
      q(supabase.from('product_costs').select('*').order('desde', { ascending: false }))])
    const custo = {}
    for (const c of costs) if (custo[c.product_id] == null) custo[c.product_id] = Number(c.preco)
    return { products, history, costs, custo }
  })
  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const prod = byId(data.products)
  return (
    <div className="stack">
      <div className="row"><p className="muted">Se mudares o preço de um combustível com turnos abertos, a app pede o contador de cada mangueira nesse momento: os litros até aí contam ao preço antigo e os seguintes ao preço novo.</p><div className="spacer" />
        <Btn icon="plus" onClick={() => setModal({ p: null })}>Novo produto</Btn></div>
      <section className="panel"><div className="table-wrap"><table className="t">
        <thead><tr><th>Produto</th><th>Tipo</th><th>Unidade</th><th className="right">Preço de venda</th><th className="right">Preço de compra</th><th className="right">Margem/unid.</th><th>Estado</th><th /></tr></thead>
        <tbody>{data.products.map(p => (
          <tr key={p.id}>
            <td><span className="row" style={{ gap: 8 }}><span className="dot" style={{ background: p.cor }} /><b>{p.nome}</b></span></td>
            <td>{TIPOS_PRODUTO[p.tipo]}</td><td>{p.unidade}</td>
            <td className="right num"><b>{mt(p.preco)}</b>{p.tipo === 'gas' && <div className="muted" style={{ fontSize: 12 }}>vasilhame {n2(p.preco_vasilhame)} · compra vazia {n2(p.preco_compra_vazia)}</div>}</td>
            <td className="right num">{data.custo[p.id] != null ? mt(data.custo[p.id]) : <span className="muted">por definir</span>}</td>
            <td className="right num">{data.custo[p.id] != null ? n2(Number(p.preco) - data.custo[p.id]) : '—'}</td>
            <td>{p.activo ? <Tag kind="validado">Activo</Tag> : <Tag>Inactivo</Tag>}</td>
            <td className="right"><Btn small variant="ghost" icon="edit" onClick={() => setModal({ p })}>Editar</Btn></td>
          </tr>
        ))}</tbody>
      </table></div></section>
      <section className="panel">
        <div className="panel-head"><h2>Histórico de preços</h2></div>
        {data.history.length === 0 ? <Empty title="Sem alterações" /> : (
          <table className="t"><tbody>{data.history.map(h => (
            <tr key={h.id}><td className="num">{dtt(h.alterado_em)}</td><td>{prod[h.product_id]?.nome}</td>
              <td className="right num">{h.preco_anterior == null ? 'novo' : n2(h.preco_anterior)} → <b>{n2(h.preco_novo)}</b></td></tr>
          ))}</tbody></table>
        )}
      </section>
      {modal && <ProductForm product={modal.p} custo={modal.p ? data.custo[modal.p.id] : null} onClose={() => setModal(null)} onSaved={reload} />}
    </div>
  )
}

function ProductForm({ product, onClose, onSaved, custo }) {
  const [f, setF] = useState({ nome: product?.nome || '', tipo: product?.tipo || 'combustivel', unidade: product?.unidade || 'L', preco: product?.preco ?? '', cor: product?.cor || '#1F4E8C', activo: product?.activo ?? true, ordem: product?.ordem ?? 10, preco_vasilhame: product?.preco_vasilhame ?? '', preco_compra_vazia: product?.preco_compra_vazia ?? '' })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const [abertas, setAbertas] = useState(null)   // mangueiras de turnos abertos, quando o preço muda
  const [compra, setCompra] = useState(custo != null ? String(custo) : '')
  async function guardarCompra(productId) {
    const c = parseNum(compra)
    if (c == null || c === custo) return
    if (c <= 0) throw new Error('Preço de compra inválido.')
    await q(supabase.from('product_costs').insert({ product_id: productId, preco: c }))
  }
  const [cont, setCont] = useState({})
  async function save() {
    const preco = parseNum(f.preco)
    if (preco == null || preco < 0) throw new Error('Indica um preço válido.')
    const row = { nome: f.nome.trim(), tipo: f.tipo, unidade: f.unidade.trim() || 'L', cor: f.cor, activo: f.activo, ordem: Number(f.ordem) || 0 }
    if (f.tipo === 'gas') {
      const vas = parseNum(f.preco_vasilhame) ?? 0, cv = parseNum(f.preco_compra_vazia) ?? 0
      if (vas < 0 || cv < 0) throw new Error('Os preços das botijas não podem ser negativos.')
      row.preco_vasilhame = vas; row.preco_compra_vazia = cv
      if (f.unidade.trim() === 'L') row.unidade = 'un'
    }
    if (!product) {
      const [novo] = await q(supabase.from('products').insert({ ...row, preco }).select('id'))
      await guardarCompra(novo.id)
      onSaved(); return 'Produto criado'
    }
    const mudaPreco = preco !== Number(product.preco)
    let n = 0
    if (mudaPreco) {
      const rows = abertas ?? await q(supabase.rpc('open_readings_for_product', { p_product_id: product.id }))
      if (rows.length && !abertas) {
        setAbertas(rows)
        throw new Error('Há turnos abertos a vender este produto. Escreve o contador de cada mangueira agora, antes do preço mudar.')
      }
      const readings = rows.map(r => ({ reading_id: r.reading_id, leitura: parseNum(cont[r.reading_id]) }))
      const falta = rows.find(r => parseNum(cont[r.reading_id]) == null)
      if (falta) throw new Error(`Falta o contador de ${falta.codigo} (${falta.area}).`)
      n = await q(supabase.rpc('change_product_price', { p_product_id: product.id, p_preco: preco, p_readings: readings }))
    }
    await q(supabase.from('products').update(row).eq('id', product.id))
    await guardarCompra(product.id)
    onSaved()
    return mudaPreco ? (n ? `Preço mudado. ${n} mangueira${n > 1 ? 's' : ''} em turnos abertos passam ao preço novo a partir do contador registado.` : 'Preço mudado') : 'Produto actualizado'
  }
  return (
    <FormModal title={product ? `Editar ${product.nome}` : 'Novo produto'} onClose={onClose} onSubmit={save}>
      <Field label="Nome"><Input required value={f.nome} onChange={set('nome')} /></Field>
      <div className="grid2">
        <Field label="Tipo"><Select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_PRODUTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Unidade" hint="L, un, balde, lata…"><Input value={f.unidade} onChange={set('unidade')} /></Field>
      </div>
      <div className="grid2">
        <Field label={f.tipo === 'gas' ? 'Preço da recarga (troca) com IVA (MT)' : 'Preço de venda com IVA (MT)'}><Input required value={f.preco} onChange={set('preco')} inputMode="decimal" /></Field>
        <Field label={f.tipo === 'gas' ? 'Preço de compra da recarga (MT)' : 'Preço de compra (MT)'} hint={f.tipo === 'gas' ? 'Quanto pagas ao fornecedor por cada recarga. Só o admin vê.' : 'Da factura da Petromoc. Só o admin vê. As recepções novas ficam com este preço.'}><Input value={compra} onChange={e => setCompra(e.target.value)} inputMode="decimal" /></Field>
        {f.tipo === 'gas' && <>
          <Field label="Preço da botija vazia (MT)" hint="Vasilhame. Cheia nova = recarga + vasilhame."><Input value={f.preco_vasilhame} onChange={set('preco_vasilhame')} inputMode="decimal" /></Field>
          <Field label="Preço de compra de vazia (MT)" hint="Quanto o caixa paga por uma vazia comprada a um cliente."><Input value={f.preco_compra_vazia} onChange={set('preco_compra_vazia')} inputMode="decimal" /></Field>
        </>}
        <Field label="Cor"><Input type="color" value={f.cor} onChange={set('cor')} style={{ padding: 4 }} /></Field>
      </div>
      <Field label="Ordem na lista"><Input type="number" value={f.ordem} onChange={set('ordem')} /></Field>
      {product && <label className="check"><input type="checkbox" checked={f.activo} onChange={set('activo')} />Produto activo</label>}
      {abertas?.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="note warn">Há turnos abertos a vender {product.nome}. Pede a cada operador o número que o contador mostra <b>agora</b>: os litros até aí contam ao preço antigo e os seguintes ao preço novo.</div>
          {abertas.map(r => (
            <Field key={r.reading_id} label={`Contador ${r.codigo} · ${r.area}`} hint={`${r.bomba} · ${r.operador || ''} · mínimo ${n2(r.minimo)} · preço actual ${n2(r.preco_actual)}`}>
              <Input className="num" inputMode="decimal" value={cont[r.reading_id] ?? ''} onChange={e => setCont(c => ({ ...c, [r.reading_id]: e.target.value }))} />
            </Field>
          ))}
        </div>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- Mangueiras
function Hoses() {
  const [modal, setModal] = useState(null)
  const { data, loading, error, reload } = useData(async () => {
    const [hoses, products, tanks, sides, open] = await Promise.all([getHoses(), getProducts(), getTanks(), getSides(),
      q(supabase.from('shift_readings').select('hose_id, shifts!inner(estado)').eq('shifts.estado', 'aberto'))])
    return { hoses, products, tanks, sides, busy: new Set(open.map(r => r.hose_id)) }
  })
  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const prod = byId(data.products)
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row"><p className="muted">Lado A, Lado B e Posto AMAD, cada um com o seu fecho de turno. O contador de cada mangueira é a leitura com que o próximo turno desse lado começa.</p><div className="spacer" />
        <Btn icon="plus" onClick={() => setModal({ h: null })} disabled={!data.products.length}>Nova mangueira</Btn></div>
      {data.sides.filter(x => x.tipo === 'combustivel').map(side => {
        const hs = data.hoses.filter(h => h.side_id === side.id)
        const emTurno = hs.some(h => data.busy.has(h.id))
        return (
          <section key={side.id} className="panel">
            <div className="panel-head">
              <h2>{side.nome}</h2><span className="muted">{[...new Set(hs.map(h => h.bomba))].length} bombas · {hs.length} mangueiras</span>
              <div className="spacer" />
              {emTurno && <Tag kind="aberto">Turno aberto</Tag>}
              <Btn small variant="secondary" onClick={() => setModal({ contadores: side })} disabled={!hs.length || emTurno}>Acertar contadores</Btn>
            </div>
            {hs.length === 0 ? <Empty title="Sem mangueiras neste lado" /> : (
              <div className="table-wrap"><table className="t">
                <thead><tr><th>Bomba</th><th>Mangueira</th><th>Produto</th><th>Tanque a trabalhar</th><th>Contador actual</th><th>Estado</th><th /></tr></thead>
                <tbody>{hs.map(h => (
                  <tr key={h.id}>
                    <td>{h.bomba}</td><td><b>{h.codigo}</b></td>
                    <td><span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: prod[h.product_id]?.cor }} />{prod[h.product_id]?.nome}</span></td>
                    <td>{data.tanks.find(t => t.side_id === h.side_id && t.product_id === h.product_id && t.estado === 'activo')?.nome || <span className="neg">nenhum tanque ligado</span>}</td>
                    <td><Meter value={h.leitura_actual} size="sm" /></td>
                    <td>{data.busy.has(h.id) ? <Tag kind="aberto">Em turno</Tag> : h.activo ? <Tag kind="validado">Activa</Tag> : <Tag>Inactiva</Tag>}</td>
                    <td className="right"><Btn small variant="ghost" icon="edit" onClick={() => setModal({ h })}>Editar</Btn></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        )
      })}
      {modal?.h !== undefined && <HoseForm hose={modal.h} busy={modal.h && data.busy.has(modal.h.id)} products={data.products} tanks={data.tanks} sides={data.sides} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.contadores && <CountersForm side={modal.contadores} hoses={data.hoses.filter(h => h.side_id === modal.contadores.id)} products={prod} onClose={() => setModal(null)} onSaved={reload} />}
    </div>
  )
}

function CountersForm({ side, hoses, products, onClose, onSaved }) {
  const [vals, setVals] = useState(() => Object.fromEntries(hoses.map(h => [h.id, String(h.leitura_actual)])))
  const [mans, setMans] = useState(() => Object.fromEntries(hoses.map(h => [h.id, String(h.leitura_manual ?? 0)])))
  async function save() {
    const items = [], manuais = []
    for (const h of hoses) {
      const v = parseNum(vals[h.id]), m = parseNum(mans[h.id])
      if (v == null || v < 0) throw new Error(`Contador electrónico inválido em ${h.codigo}.`)
      if (m == null || m < 0) throw new Error(`Contador manual inválido em ${h.codigo}.`)
      if (v !== Number(h.leitura_actual)) items.push({ id: h.id, leitura: v })
      if (m !== Number(h.leitura_manual ?? 0)) manuais.push({ id: h.id, leitura_manual: m })
    }
    if (!items.length && !manuais.length) return 'Nada mudou'
    if (items.length) await q(supabase.rpc('set_hose_counters', { p_items: items }))
    if (manuais.length) await q(supabase.rpc('set_manual_counters', { p_items: manuais }))
    onSaved()
    const n = items.length + manuais.length
    return `${n} contador${n > 1 ? 'es' : ''} actualizado${n > 1 ? 's' : ''}`
  }
  const bombas = [...new Set(hoses.map(h => h.bomba))]
  return (
    <FormModal title={`Acertar contadores — ${side.nome}`} onClose={onClose} onSubmit={save} submitLabel="Guardar contadores">
      <p className="muted">Escreve o número que cada contador mostra agora. O próximo turno deste lado começa com estes valores.</p>
      {bombas.map(b => (
        <div key={b} className="stack" style={{ gap: 8 }}>
          <h3>{b}</h3>
          <div className="grid2">
            {hoses.filter(h => h.bomba === b).map(h => (
              <div key={h.id} className="manual-box">
                <b style={{ fontSize: 14 }}>{h.codigo} — {products[h.product_id]?.nome || ''}</b>
                <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  <Field label={`Electrónico ${h.codigo}`}><Input value={vals[h.id]} onChange={e => setVals(v => ({ ...v, [h.id]: e.target.value }))} inputMode="decimal" /></Field>
                  <Field label={`Manual ${h.codigo}`}><Input value={mans[h.id]} onChange={e => setMans(v => ({ ...v, [h.id]: e.target.value }))} inputMode="decimal" /></Field>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </FormModal>
  )
}

function HoseForm({ hose, busy, products, tanks, sides, onClose, onSaved }) {
  const [f, setF] = useState({ side_id: hose?.side_id || '', codigo: hose?.codigo || '', bomba: hose?.bomba || '', product_id: hose?.product_id || '', tank_id: hose?.tank_id || '', leitura_actual: hose?.leitura_actual ?? '', activo: hose?.activo ?? true, ordem: hose?.ordem ?? 0 })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const changedMeter = hose && parseNum(f.leitura_actual) !== Number(hose.leitura_actual)
  async function save() {
    const leitura = parseNum(f.leitura_actual)
    if (leitura == null || leitura < 0) throw new Error('Indica o contador actual da mangueira.')
    if (busy && (changedMeter || String(f.side_id) !== String(hose.side_id))) throw new Error('Esta mangueira está num turno aberto. Fecha o turno antes de mudar o contador ou o lado.')
    const row = { side_id: Number(f.side_id), codigo: f.codigo.trim(), bomba: f.bomba.trim(), product_id: Number(f.product_id), activo: f.activo, ordem: Number(f.ordem) || 0 }
    if (hose) {
      await q(supabase.from('hoses').update(row).eq('id', hose.id))
      if (changedMeter) await q(supabase.rpc('set_hose_counters', { p_items: [{ id: hose.id, leitura }] }))
    } else await q(supabase.from('hoses').insert({ ...row, leitura_actual: leitura }))
    onSaved()
    return hose ? 'Mangueira actualizada' : 'Mangueira registada'
  }
  const fuel = products.filter(p => p.tipo === 'combustivel')
  return (
    <FormModal title={hose ? `Editar ${hose.codigo}` : 'Nova mangueira'} onClose={onClose} onSubmit={save}>
      <Field label="Lado"><Select required value={f.side_id} onChange={set('side_id')}><option value="">Escolher…</option>{sides.filter(x => x.tipo === 'combustivel').map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</Select></Field>
      <div className="grid2">
        <Field label="Bomba" hint="ex.: BOMBA 1"><Input required value={f.bomba} onChange={set('bomba')} /></Field>
        <Field label="Código" hint="ex.: B1 - D"><Input required value={f.codigo} onChange={set('codigo')} /></Field>
      </div>
      <Field label="Produto"><Select required value={f.product_id} onChange={set('product_id')}><option value="">Escolher…</option>{fuel.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</Select></Field>
      <p className="muted" style={{ fontSize: 13 }}>A mangueira tira sempre do tanque que está a trabalhar no seu lado para este produto.</p>
      <Field label="Contador actual" hint={hose ? 'Só muda isto se o contador foi trocado ou reiniciado.' : 'O número que o contador da bomba mostra agora.'}>
        <Input required value={f.leitura_actual} onChange={set('leitura_actual')} inputMode="decimal" disabled={busy} />
      </Field>
      {changedMeter && <div className="note warn">O próximo turno vai começar com este contador em vez de {n2(hose.leitura_actual)}.</div>}
      <Field label="Ordem" hint="Ordem em que aparece no fecho"><Input type="number" value={f.ordem} onChange={set('ordem')} /></Field>
      {hose && <label className="check"><input type="checkbox" checked={f.activo} onChange={set('activo')} />Mangueira em uso</label>}
    </FormModal>
  )
}

// ---------------------------------------------------------------- Áreas e serviços
function AreasServices() {
  const act = useAction()
  const [modal, setModal] = useState(null)
  const { data, loading, error, reload } = useData(async () => ({ sides: await getSides(), types: await getServiceTypes() }))
  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const renomear = (x) => {
    const v = window.prompt('Nome da área', x.nome)
    if (v && v.trim() && v.trim() !== x.nome) act(() => q(supabase.from('sides').update({ nome: v.trim() }).eq('id', x.id)), 'Área renomeada').then(ok => ok && reload())
  }
  const toggle = (x) => act(() => q(supabase.from('sides').update({ activo: !x.activo }).eq('id', x.id)), x.activo ? 'Área desactivada' : 'Área activada').then(ok => ok && reload())
  const grupos = [['lavagem', 'Lavagem'], ['recauchutagem', 'Recauchutagem']]
  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="panel">
        <div className="panel-head"><h2>Áreas do posto</h2><span className="muted">Cada área tem o seu turno e fecho de caixa</span></div>
        <table className="t"><tbody>{data.sides.map(x => (
          <tr key={x.id}>
            <td><b>{x.nome}</b></td><td>{TIPOS_AREA[x.tipo]}</td>
            <td>{x.activo ? <Tag kind="validado">Activa</Tag> : <Tag>Inactiva</Tag>}</td>
            <td className="right" style={{ whiteSpace: 'nowrap' }}>
              <Btn small variant="ghost" icon="edit" onClick={() => renomear(x)}>Renomear</Btn>
              <Btn small variant="ghost" onClick={() => toggle(x)}>{x.activo ? 'Desactivar' : 'Activar'}</Btn>
            </td>
          </tr>
        ))}</tbody></table>
      </section>
      {grupos.map(([tipo, titulo]) => {
        const ts = data.types.filter(t => t.area_tipo === tipo)
        return (
          <section key={tipo} className="panel">
            <div className="panel-head"><h2>Serviços — {titulo}</h2><div className="spacer" /><Btn small icon="plus" onClick={() => setModal({ tipo, s: null })}>Novo serviço</Btn></div>
            {ts.length === 0 ? <Empty title="Sem serviços" /> : (
              <table className="t"><tbody>{ts.map(t => (
                <tr key={t.id}>
                  <td><b>{t.nome}</b></td>
                  <td className="right num">{Number(t.preco) > 0 ? mt(t.preco) : <span className="muted">preço livre</span>}</td>
                  <td>{t.activo ? <Tag kind="validado">Activo</Tag> : <Tag>Inactivo</Tag>}</td>
                  <td className="right"><Btn small variant="ghost" icon="edit" onClick={() => setModal({ tipo, s: t })}>Editar</Btn></td>
                </tr>
              ))}</tbody></table>
            )}
          </section>
        )
      })}
      <p className="muted" style={{ fontSize: 13 }}>Na área Óleos, o operador vende os produtos do tipo Lubrificante, com o preço de Produtos e preços. Na área Gás, o caixa vende as botijas do tipo Gás (troca, cheia nova, vazia) e compra vazias.</p>
      <p className="muted" style={{ fontSize: 13 }}>Com preço na tabela, o operador não consegue cobrar outro valor. Com preço 0 ("preço livre"), o operador escreve o valor cobrado.</p>
      {modal && <ServiceTypeForm tipo={modal.tipo} item={modal.s} onClose={() => setModal(null)} onSaved={reload} />}
    </div>
  )
}

function ServiceTypeForm({ tipo, item, onClose, onSaved }) {
  const [f, setF] = useState({ nome: item?.nome || '', preco: item?.preco ?? '', activo: item?.activo ?? true, ordem: item?.ordem ?? 10 })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  async function save() {
    const preco = parseNum(f.preco) ?? 0
    if (preco < 0) throw new Error('Preço inválido.')
    const row = { area_tipo: tipo, nome: f.nome.trim(), preco, activo: f.activo, ordem: Number(f.ordem) || 0 }
    if (item) await q(supabase.from('service_types').update(row).eq('id', item.id))
    else await q(supabase.from('service_types').insert(row))
    onSaved()
    return item ? 'Serviço actualizado' : 'Serviço criado'
  }
  return (
    <FormModal title={item ? `Editar ${item.nome}` : 'Novo serviço'} onClose={onClose} onSubmit={save}>
      <Field label="Nome"><Input required value={f.nome} onChange={set('nome')} /></Field>
      <Field label="Preço (MT)" hint="0 = o operador escreve o valor"><Input value={f.preco} onChange={set('preco')} inputMode="decimal" /></Field>
      <Field label="Ordem na lista"><Input type="number" value={f.ordem} onChange={set('ordem')} /></Field>
      {item && <label className="check"><input type="checkbox" checked={f.activo} onChange={set('activo')} />Serviço activo</label>}
    </FormModal>
  )
}

// ---------------------------------------------------------------- Utilizadores
const FUNCOES = { operador: 'Operador', subgerente: 'Subgerente', admin: 'Administrador' }
function Users({ profile }) {
  const act = useAction()
  const [modal, setModal] = useState(null)
  const { data: all, loading, error, reload } = useData(async () => ({ profiles: await getProfiles(), sides: await getSides() }))
  if (loading && !all) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const data = all.profiles, sides = all.sides
  const sideName = byId(sides)
  const upd = (p, row, msg) => act(() => q(supabase.from('profiles').update(row).eq('id', p.id)), msg).then(ok => ok && reload())
  return (
    <div className="stack">
      <div className="row"><p className="muted">Os operadores entram com o nome de utilizador e a senha que definires aqui. O subgerente trabalha nas suas áreas como um operador e também regista as recepções de combustível.</p><div className="spacer" />
        <Btn icon="plus" onClick={() => setModal('novo')}>Novo operador</Btn></div>
      <section className="panel"><div className="table-wrap"><table className="t">
        <thead><tr><th>Nome</th><th>Utilizador</th><th>Função</th><th>Áreas</th><th>Estado</th><th /></tr></thead>
        <tbody>{data.map(p => {
          const me = p.id === profile.id
          return (
            <tr key={p.id}>
              <td><b>{p.nome}</b>{me && <span className="muted"> (tu)</span>}{p.email && !p.email.includes('+') && <div className="muted" style={{ fontSize: 12 }}>{p.email}</div>}</td>
              <td className="num">{p.username}</td>
              <td>{me ? FUNCOES[p.role] : (
                <Select aria-label={`Função de ${p.nome}`} value={p.role} style={{ minHeight: 34, width: 'auto', padding: '4px 8px' }} onChange={e => {
                  const role = e.target.value
                  if (role === 'admin' && !confirmar(`Dar acesso total de administrador a ${p.nome}?`)) { e.target.value = p.role; return }
                  upd(p, { role }, `${p.nome}: ${FUNCOES[role]}`)
                }}>
                  {Object.entries(FUNCOES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>)}</td>
              <td>{p.role === 'admin' ? <span className="muted">Todas</span> : (p.areas || []).length ? <div className="row" style={{ gap: 4 }}>{p.areas.map(a => <Tag key={a}>{sideName[a]?.nome}</Tag>)}</div> : <span className="neg">Nenhuma</span>}
                {p.role !== 'admin' && <Btn small variant="ghost" icon="edit" onClick={() => setModal({ areas: p })}>Áreas</Btn>}</td>
              <td>{p.activo ? <Tag kind="validado">Activo</Tag> : <Tag kind="red">Inactivo</Tag>}</td>
              <td className="right" style={{ whiteSpace: 'nowrap' }}>
                <Btn small variant="ghost" onClick={() => setModal({ senha: p })}>Definir senha</Btn>
                {!me && <Btn small variant="ghost" onClick={() => upd(p, { activo: !p.activo }, p.activo ? 'Utilizador desactivado' : 'Utilizador activado')}>{p.activo ? 'Desactivar' : 'Activar'}</Btn>}
              </td>
            </tr>
          )
        })}</tbody>
      </table></div></section>
      {modal === 'novo' && <NewOperator admin={profile} sides={sides} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.areas && <AreasForm user={modal.areas} sides={sides} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.senha && <SetPassword user={modal.senha} onClose={() => setModal(null)} />}
    </div>
  )
}

// Email interno do operador: usa o email do admin com "+utilizador" (ex.: vassim+joao@gmail.com)
function operatorEmail(adminEmail, username) {
  const [local, domain] = (adminEmail || '').split('@')
  if (!local || !domain) return `${username}@fuelflow.app`
  return `${local.split('+')[0]}+${username}@${domain}`
}

function AreaPicker({ sides, value, onChange }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id])
  return (
    <div className="field">
      <span>Áreas onde pode trabalhar</span>
      <div className="grid2" style={{ gap: 6 }}>
        {sides.filter(x => x.activo).map(x => (
          <label key={x.id} className="check"><input type="checkbox" checked={value.includes(x.id)} onChange={() => toggle(x.id)} />{x.nome}</label>
        ))}
      </div>
    </div>
  )
}

function AreasForm({ user, sides, onClose, onSaved }) {
  const [areas, setAreas] = useState(user.areas || [])
  async function save() {
    await q(supabase.from('profiles').update({ areas }).eq('id', user.id))
    onSaved()
    return `Áreas de ${user.nome} guardadas`
  }
  return (
    <FormModal title={`Áreas de ${user.nome}`} onClose={onClose} onSubmit={save}>
      <AreaPicker sides={sides} value={areas} onChange={setAreas} />
      {areas.length === 0 && <div className="note warn">Sem nenhuma área, {user.nome} não consegue abrir turnos.</div>}
    </FormModal>
  )
}

function NewOperator({ admin, sides, onClose, onSaved }) {
  const [f, setF] = useState({ nome: '', username: '', password: '' })
  const [areas, setAreas] = useState([])
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const username = f.username.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]/g, '')
  async function save() {
    if (username.length < 3) throw new Error('O nome de utilizador deve ter pelo menos 3 letras ou números.')
    if (f.password.length < 6) throw new Error('A senha deve ter pelo menos 6 caracteres.')
    if (!areas.length) throw new Error('Escolhe pelo menos uma área onde o operador pode trabalhar.')
    const exists = await q(supabase.from('profiles').select('id').eq('username', username))
    if (exists.length) throw new Error('Esse nome de utilizador já existe.')
    const { data, error } = await signupClient.auth.signUp({
      email: operatorEmail(admin.email, username), password: f.password,
      options: { data: { nome: f.nome.trim(), username } },
    })
    if (error) throw new Error(traduzErro(error.message))
    const uid = data.user?.id
    if (!uid) throw new Error('Não foi possível criar o utilizador.')
    await q(supabase.from('profiles').update({ activo: true, nome: f.nome.trim(), areas }).eq('id', uid))
    await q(supabase.rpc('admin_confirm_user', { p_user_id: uid }))
    await signupClient.auth.signOut().catch(() => {})
    onSaved()
    return `Operador criado. ${f.nome.trim()} entra com "${username}".`
  }
  return (
    <FormModal title="Novo operador" onClose={onClose} onSubmit={save} submitLabel="Criar operador">
      <Field label="Nome"><Input required value={f.nome} onChange={set('nome')} autoFocus /></Field>
      <Field label="Nome de utilizador" hint={username ? `Entra com: ${username}` : 'Sem espaços nem acentos, ex.: joao'}><Input required value={f.username} onChange={set('username')} autoCapitalize="none" /></Field>
      <Field label="Senha" hint="Pelo menos 6 caracteres. Diz ao operador; podes mudá-la depois."><Input required value={f.password} onChange={set('password')} minLength={6} /></Field>
      <AreaPicker sides={sides} value={areas} onChange={setAreas} />
    </FormModal>
  )
}

function SetPassword({ user, onClose }) {
  const [pw, setPw] = useState('')
  async function save() {
    await q(supabase.rpc('admin_set_password', { p_user_id: user.id, p_password: pw }))
    return `Senha de ${user.nome} alterada`
  }
  return (
    <FormModal title={`Nova senha para ${user.nome}`} onClose={onClose} onSubmit={save} submitLabel="Definir senha">
      <Field label="Nova senha" hint="Pelo menos 6 caracteres"><Input required minLength={6} value={pw} onChange={e => setPw(e.target.value)} autoFocus /></Field>
      <p className="muted">Entra com o utilizador <b>{user.username}</b>.</p>
    </FormModal>
  )
}

// ---------------------------------------------------------------- A minha conta
function MyAccount({ profile }) {
  const act = useAction()
  const [pw, setPw] = useState({ a: '', b: '' })
  const save = async (e) => {
    e.preventDefault()
    if (pw.a !== pw.b) return act(async () => { throw new Error('As senhas não coincidem.') })
    const ok = await act(async () => { const { error } = await supabase.auth.updateUser({ password: pw.a }); if (error) throw new Error(traduzErro(error.message)) }, 'Senha alterada')
    if (ok) setPw({ a: '', b: '' })
  }
  return (
    <form className="panel panel-body stack" style={{ maxWidth: 420 }} onSubmit={save}>
      <div><b>{profile.nome}</b><div className="muted">{profile.email} · utilizador <b>{profile.username}</b></div></div>
      <Field label="Nova senha"><Input type="password" required minLength={6} value={pw.a} onChange={e => setPw(x => ({ ...x, a: e.target.value }))} autoComplete="new-password" /></Field>
      <Field label="Repetir nova senha"><Input type="password" required minLength={6} value={pw.b} onChange={e => setPw(x => ({ ...x, b: e.target.value }))} autoComplete="new-password" /></Field>
      <div><button className="btn">Mudar a minha senha</button></div>
    </form>
  )
}

// ---------------------------------------------------------------- Cópia de segurança
function Backup() {
  const act = useAction()
  const [prog, setProg] = useState(null)
  const [ultima, setUltima] = useState(ultimaCopia())
  async function descarregar() {
    setProg({ feitas: 0, total: TABELAS.length, nome: '' })
    const settings = await getSettings().catch(() => null)
    await act(async () => {
      const n = await descarregarCopia(settings?.empresa, (feitas, total, nome) => setProg({ feitas, total, nome }))
      return n
    }, 'Cópia de segurança descarregada')
    setProg(null); setUltima(ultimaCopia())
  }
  const pct = prog ? Math.round((prog.feitas / prog.total) * 100) : 0
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <section className="panel panel-body stack">
        <h2>Descarregar todos os dados</h2>
        <p className="muted">Cria um ficheiro Excel com tudo o que está no FuelFlow: clientes, lançamentos, pagamentos, resumos, turnos, leituras, tanques, recepções, produtos, preços e utilizadores. Cada tipo de dado fica numa folha.</p>
        <p className="muted">O plano gratuito do Supabase não guarda cópias que possas recuperar. Faz esta cópia <b>pelo menos uma vez por semana</b> e guarda o ficheiro fora deste computador (Google Drive, email, pen).</p>
        {prog ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="tank-bar" style={{ height: 14 }}><i style={{ width: pct + '%', background: 'var(--blue)' }} /></div>
            <span className="muted">{prog.feitas < prog.total ? `A ler ${prog.nome}… (${prog.feitas + 1} de ${prog.total})` : 'A criar o ficheiro…'}</span>
          </div>
        ) : (
          <div><Btn icon="download" onClick={descarregar}>Descarregar cópia completa (Excel)</Btn></div>
        )}
        <div className={`note ${ultima ? 'ok' : 'warn'}`}>{ultima ? <>Última cópia feita neste computador: <b>{dtt(ultima)}</b></> : 'Ainda não foi feita nenhuma cópia neste computador.'}</div>
      </section>
    </div>
  )
}
