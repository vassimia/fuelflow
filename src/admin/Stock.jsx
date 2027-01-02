import { useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getProducts, getTanks, getSides, getHoses, getProfiles, getSettings, byId } from '../lib/refs.js'
import SwitchTankForm from '../components/SwitchTank.jsx'
import { mt, lt, n2, dt, dtt, today, parseNum, addDays } from '../lib/format.js'
import { PageHead, Loading, ErrorNote, Empty, Btn, Field, Input, Select, Textarea, FormModal, Tag, useAction, confirmar, VaretaDif } from '../components/ui.jsx'
import TankBar from '../components/TankBar.jsx'
import { GasAdmin } from '../components/Gas.jsx'

export default function Stock() {
  const act = useAction()
  const [modal, setModal] = useState(null)
  const [tab, setTab] = useState('ciclos')
  const { data, loading, error, reload } = useData(async () => {
    const since = addDays(today(), -90)
    const [products, tanks, deliveries, dips, sides, hoses, cycles, open, profiles, settings] = await Promise.all([
      getProducts(), getTanks(),
      q(supabase.from('tank_deliveries').select('*').gte('data', since).order('data', { ascending: false }).order('id', { ascending: false })),
      q(supabase.from('tank_dips').select('*').order('medido_em', { ascending: false }).limit(200)),
      getSides(), getHoses(),
      q(supabase.from('tank_cycle_status').select('*').order('iniciado_em', { ascending: false }).limit(300)),
      q(supabase.from('shifts').select('id, side_id').eq('estado', 'aberto')),
      getProfiles(), getSettings(),
    ])
    return { products, tanks, deliveries, dips, sides, hoses, cycles, open, profiles: byId(profiles), tol: Number(settings?.tolerancia_vareta ?? 50) }
  })
  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const { products, tanks, deliveries, dips, sides, hoses, cycles, open, profiles, tol } = data
  const semPreco = deliveries.filter(d => d.preco_custo == null)
  const prod = byId(products), sd = byId(sides)
  const tk = Object.fromEntries(tanks.map(t => [t.id, { ...t, nome: `${t.nome} (${sd[t.side_id]?.nome || ''})` }]))
  const close = () => setModal(null)
  const apagarRecepcao = (d) => confirmar(`Apagar a recepção de ${lt(d.quantidade)}? O nível do tanque baixa nesse valor.`) &&
    act(() => q(supabase.from('tank_deliveries').delete().eq('id', d.id)), 'Recepção apagada').then(ok => ok && reload())

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHead title="Tanques e stock" sub="Em cada lado trabalha um tanque de cada produto. O nível desce com os turnos e sobe com as recepções.">
        <Btn variant="secondary" icon="plus" onClick={() => setModal({ tanque: null })}>Novo tanque</Btn>
        <Btn variant="secondary" onClick={() => setModal('medicao')} disabled={!tanks.length}>Registar medição</Btn>
        <Btn icon="plus" onClick={() => setModal('recepcao')} disabled={!tanks.length}>Registar recepção</Btn>
      </PageHead>

      <section className="panel">
        {tanks.length === 0 ? <Empty title="Ainda sem tanques" action={<Btn icon="plus" onClick={() => setModal({ tanque: null })}>Registar tanque</Btn>}>Regista cada tanque com o produto e a capacidade.</Empty> : (
          <div className="panel-body stack" style={{ gap: 22 }}>
            {sides.filter(x => x.tipo === 'combustivel').map(side => {
              const ts = tanks.filter(t => t.side_id === side.id)
              return (
                <div key={side.id} className="stack" style={{ gap: 10 }}>
                  <div className="row"><h2>{side.nome}</h2><div className="spacer" />
                    {ts.some(t => ts.filter(x => x.product_id === t.product_id && x.activo).length > 1) && <Btn small variant="secondary" icon="tank" onClick={() => setModal({ troca: side })}>Trocar tanque</Btn>}
                    {ts.length > 0 && <Btn small icon="check" onClick={() => setModal({ preparar: side })}>Preparar {side.nome}</Btn>}</div>
                  {ts.length === 0 ? <p className="muted">Sem tanques registados neste lado.</p> : (
                    <div className="tank-grid">
                      {ts.map(t => (
                        <TankBar key={t.id} tank={t} product={prod[t.product_id]}>
                          <span className="tankc-meta">Lastro {lt(t.lastro)} · mínimo {lt(t.nivel_minimo)}</span>
                          {t.estado !== 'activo' && t.activo && <Btn small variant="ghost" onClick={() => setModal({ troca: side, productId: t.product_id, to: t.id })}>Pôr a trabalhar</Btn>}
                          <Btn small variant="ghost" icon="edit" onClick={() => setModal({ tanque: t })}>Editar</Btn>
                        </TankBar>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {products.some(p => p.tipo === 'gas') && <GasAdmin />}

      <div>
        <div className="tabs">
          <button className={`tab ${tab === 'ciclos' ? 'on' : ''}`} onClick={() => setTab('ciclos')}>Ciclos e perdas</button>
          <button className={`tab ${tab === 'recepcoes' ? 'on' : ''}`} onClick={() => setTab('recepcoes')}>Recepções e compras (90 dias){semPreco.length > 0 && <span className="tag red" style={{ marginLeft: 6 }}>{semPreco.length} sem preço</span>}</button>
          <button className={`tab ${tab === 'medicoes' ? 'on' : ''}`} onClick={() => setTab('medicoes')}>Medições</button>
        </div>
        {tab === 'ciclos' && <Cycles cycles={cycles} sides={sd} products={prod} />}
        {tab === 'recepcoes' && (
          <section className="panel">
            {deliveries.length > 0 && (() => {
              const porP = {}
              for (const d of deliveries) {
                const pid = tk[d.tank_id]?.product_id; porP[pid] = porP[pid] || { l: 0, lp: 0, v: 0 }
                porP[pid].l += Number(d.quantidade)
                if (d.preco_custo != null) { porP[pid].lp += Number(d.quantidade); porP[pid].v += Number(d.quantidade) * Number(d.preco_custo) }
              }
              return (
                <div className="figures" style={{ padding: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
                  {Object.entries(porP).map(([pid, o]) => (
                    <div key={pid}><div className="v">{mt(o.v)}</div><div className="l">{prod[pid]?.nome}: {lt(o.l)} comprados{o.lp ? ` · média ${n2(o.v / o.lp)} MT/L` : ''}{o.lp < o.l ? ' · falta preço em parte' : ''}</div></div>
                  ))}
                </div>
              )
            })()}
            {semPreco.length > 0 && <div className="note warn" style={{ margin: '0 16px 12px' }}>{semPreco.length === 1 ? 'Há 1 recepção' : `Há ${semPreco.length} recepções`} sem preço de compra : o produto ainda não tinha preço de compra. Define-o em Configuração › Produtos e preços para as próximas, e carrega em "Pôr preço" nestas.</div>}
            {deliveries.length === 0 ? <Empty title="Sem recepções registadas">O subgerente regista as descargas no telemóvel, na opção "Recepção de combustível" do login dos operadores.</Empty> : (
              <div className="table-wrap"><table className="t">
                <thead><tr><th>Data</th><th>Tanque</th><th>Factura</th><th className="right">Litros</th><th className="right">Vareta antes</th><th className="right">Vareta depois</th><th className="right">Diferença</th><th className="right">Preço/L</th><th className="right">Valor da compra</th><th>Registado por</th><th /></tr></thead>
                <tbody>{deliveries.map(d => {
                  const entrou = d.nivel_antes != null && d.nivel_depois != null ? Number(d.nivel_depois) - Number(d.nivel_antes) : null
                  const df = entrou != null ? entrou - Number(d.quantidade) : null
                  return (
                    <tr key={d.id}>
                      <td className="num">{dt(d.data)}</td><td>{tk[d.tank_id]?.nome}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{d.guia || '—'}<div className="muted" style={{ fontSize: 12 }}>{d.fornecedor}</div></td>
                      <td className="right num"><b>{lt(d.quantidade)}</b></td>
                      <td className="right num">{d.nivel_antes != null ? lt(d.nivel_antes) : '—'}</td>
                      <td className="right num">{d.nivel_depois != null ? lt(d.nivel_depois) : '—'}</td>
                      <td className={`right num ${df == null ? '' : df < -0.5 ? 'neg' : df > 0.5 ? 'pos' : ''}`}>{df == null ? '—' : Math.abs(df) <= 0.5 ? 'Certo' : `${df < 0 ? '−' : '+'}${lt(Math.abs(df))}`}</td>
                      <td className="right num">{d.preco_custo != null ? n2(d.preco_custo) : <Btn small onClick={() => setModal({ preco: d })}>Pôr preço</Btn>}</td>
                      <td className="right num">{d.preco_custo != null ? <b>{mt(d.preco_custo * d.quantidade)}</b> : <span className="muted">—</span>}
                        {d.preco_custo != null && <div><button className="btn ghost small" style={{ minHeight: 24, padding: '0 6px' }} onClick={() => setModal({ preco: d })}>corrigir</button></div>}</td>
                      <td>{profiles[d.created_by]?.nome || '—'}{d.notas && <div className="muted" style={{ fontSize: 12, maxWidth: 220 }}>{d.notas}</div>}</td>
                      <td className="right"><button className="x" aria-label="Apagar" onClick={() => apagarRecepcao(d)}>✕</button></td>
                    </tr>
                  )
                })}</tbody>
              </table></div>
            )}
          </section>
        )}
        {tab === 'medicoes' && (
          <div className="stack">
            <section className="panel">
              <div className="panel-head"><h2>Tendência por tanque</h2><span className="muted">soma das diferenças · tolerância {tol} L por medição</span></div>
              {(() => {
                const agora = Date.now(), dia = 86400000
                const porTanque = tanks.filter(t => t.activo).map(t => {
                  const ds = dips.filter(d => d.tank_id === t.id && !d.ajustar)
                  const soma = (n) => ds.filter(d => agora - new Date(d.medido_em).getTime() <= n * dia).reduce((a, d) => a + Number(d.diferenca), 0)
                  return { t, ds, ultima: ds[0], s7: soma(7), s30: soma(30), serie: ds.slice(0, 20).reverse() }
                }).filter(x => x.ds.length)
                if (!porTanque.length) return <Empty title="Ainda sem medições">Os caixas medem os tanques com a vareta quando fecham o turno.</Empty>
                return (
                  <div className="trend-grid">
                    {porTanque.map(({ t, ultima, s7, s30, serie }) => {
                      const max = Math.max(tol, ...serie.map(d => Math.abs(Number(d.diferenca))))
                      const alerta = Math.abs(Number(ultima.diferenca)) > tol || Math.abs(s7) > tol * 3
                      return (
                        <div key={t.id} className={`trend-card ${alerta ? 'alerta' : ''}`}>
                          <div className="row between"><b>{tk[t.id]?.nome}</b>{alerta && <span className="tag red">Verificar</span>}</div>
                          <div className="spark" aria-hidden="true">{serie.map(d => {
                            const v = Number(d.diferenca), h = Math.max(6, Math.abs(v) / max * 100)
                            return <i key={d.id} style={{ height: h + '%', alignSelf: v < 0 ? 'flex-end' : 'flex-start', background: Math.abs(v) > tol ? 'var(--red)' : v < 0 ? '#E3A99B' : '#9FCDB2' }} title={`${dtt(d.medido_em)}: ${lt(v)}`} />
                          })}</div>
                          <div className="kv"><span>Última ({dtt(ultima.medido_em)})</span><VaretaDif dif={ultima.diferenca} tol={tol} /></div>
                          <div className="kv"><span>Últimos 7 dias</span><VaretaDif dif={s7} tol={tol * 3} /></div>
                          <div className="kv"><span>Últimos 30 dias</span><VaretaDif dif={s30} tol={tol * 10} /></div>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </section>
            <section className="panel">
              <div className="panel-head"><h2>Todas as medições</h2></div>
              {dips.length === 0 ? <Empty title="Sem medições">Os caixas medem no fecho. Também podes registar aqui uma medição.</Empty> : (
                <div className="table-wrap"><table className="t">
                  <thead><tr><th>Quando</th><th>Tanque</th><th className="right">Sistema</th><th className="right">Vareta</th><th className="right">Diferença</th><th>Origem</th><th>Por</th><th>Notas</th></tr></thead>
                  <tbody>{dips.map(d => (
                    <tr key={d.id}>
                      <td className="num">{dtt(d.medido_em)}</td><td>{tk[d.tank_id]?.nome}</td>
                      <td className="right num">{lt(d.nivel_sistema)}</td><td className="right num">{lt(d.nivel_medido)}</td>
                      <td className="right"><VaretaDif dif={d.diferenca} tol={tol} neutro={d.ajustar} /></td>
                      <td>{d.origem === 'fecho' ? `Fecho do turno #${d.shift_id ?? '—'}` : d.ajustar ? 'Acerto do sistema' : 'Manual'}</td>
                      <td>{profiles[d.created_by]?.nome || '—'}</td>
                      <td className="muted">{d.notas || ''}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              )}
            </section>
          </div>
        )}
      </div>

      {modal?.preparar && <PrepareSideForm side={modal.preparar} tanks={tanks} hoses={hoses} products={products}
        busy={open.some(o => o.side_id === modal.preparar.id)} onClose={close} onSaved={() => { close(); reload() }} />}
      {modal?.troca && <SwitchTankForm productId={modal.productId} defaultTo={modal.to} sideId={modal.troca.id} sideName={modal.troca.nome} shiftId={open.find(o => o.side_id === modal.troca.id)?.id}
        tanks={tanks} hoses={hoses} products={products} onClose={close} onSaved={() => { close(); reload() }} />}
      {modal?.preco && <PriceForm delivery={modal.preco} tank={tk[modal.preco.tank_id]} product={prod[tk[modal.preco.tank_id]?.product_id]} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.tanque !== undefined && <TankForm tank={modal.tanque} products={products} sides={sides} onClose={close} onSaved={reload} />}
      {modal === 'recepcao' && <DeliveryForm tanks={Object.values(tk).filter(t => t.activo)} onClose={close} onSaved={reload} />}
      {modal === 'medicao' && <DipForm tanks={Object.values(tk).filter(t => t.activo)} onClose={close} onSaved={reload} />}
    </div>
  )
}

function TankForm({ tank, products, sides, onClose, onSaved }) {
  const [f, setF] = useState({
    side_id: tank?.side_id || (sides.length === 1 ? sides[0].id : ''), nome: tank?.nome || '', product_id: tank?.product_id || '', lastro: tank?.lastro ?? 200, capacidade: tank?.capacidade ?? '',
    nivel_minimo: tank?.nivel_minimo ?? '', nivel_actual: tank?.nivel_actual ?? '', activo: tank?.activo ?? true,
  })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  async function save() {
    const row = { side_id: Number(f.side_id), nome: f.nome.trim(), product_id: Number(f.product_id), capacidade: parseNum(f.capacidade) || 0, nivel_minimo: parseNum(f.nivel_minimo) || 0, lastro: parseNum(f.lastro) ?? 200, activo: f.activo }
    if (tank) await q(supabase.from('tanks').update(row).eq('id', tank.id))
    else await q(supabase.from('tanks').insert({ ...row, nivel_actual: parseNum(f.nivel_actual) || 0 }))
    onSaved()
    return tank ? 'Tanque actualizado' : 'Tanque registado'
  }
  return (
    <FormModal title={tank ? 'Editar tanque' : 'Novo tanque'} onClose={onClose} onSubmit={save}>
      <Field label="Lado"><Select required value={f.side_id} onChange={set('side_id')} disabled={!!tank}><option value="">Escolher…</option>
        {sides.filter(x => x.tipo === 'combustivel').map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</Select></Field>
      <Field label="Nome"><Input required value={f.nome} onChange={set('nome')} placeholder="ex.: Tanque 1 — Gasóleo" /></Field>
      <Field label="Produto"><Select required value={f.product_id} onChange={set('product_id')} disabled={!!tank}><option value="">Escolher…</option>
        {products.filter(p => p.tipo === 'combustivel').map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</Select></Field>
      <div className="grid2">
        <Field label="Capacidade (L)"><Input value={f.capacidade} onChange={set('capacidade')} inputMode="decimal" /></Field>
        <Field label="Nível mínimo (alerta)"><Input value={f.nivel_minimo} onChange={set('nivel_minimo')} inputMode="decimal" /></Field>
      </div>
      {!tank && <Field label="Nível actual (L)" hint="Medição de hoje. Depois só muda com turnos, recepções e medições."><Input value={f.nivel_actual} onChange={set('nivel_actual')} inputMode="decimal" /></Field>}
      <Field label="Lastro (L)" hint="O que fica no fundo e a bomba já não chupa. Aparece como sobra sugerida na troca."><Input value={f.lastro} onChange={set('lastro')} inputMode="decimal" /></Field>
      {!tank && <p className="muted" style={{ fontSize: 13 }}>Se for o primeiro tanque deste produto no lado, fica logo a trabalhar. Os outros ficam parados até haver uma troca.</p>}
      {tank && <label className="check"><input type="checkbox" checked={f.activo} onChange={set('activo')} />Tanque em uso</label>}
    </FormModal>
  )
}

function DeliveryForm({ tanks, onClose, onSaved }) {
  const [f, setF] = useState({ tank_id: tanks[0]?.id || '', data: today(), quantidade: '', fornecedor: 'Petromoc', guia: '', preco_custo: '', antes: '', depois: '', notas: '' })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  async function save() {
    const qtd = parseNum(f.quantidade)
    if (!qtd || qtd <= 0) throw new Error('Indica a quantidade recebida.')
    const custo = parseNum(f.preco_custo)
    if (custo != null && custo <= 0) throw new Error('Preço de compra inválido.')
    await q(supabase.rpc('register_delivery', {
      p_tank_id: Number(f.tank_id), p_quantidade: qtd, p_guia: f.guia, p_fornecedor: f.fornecedor,
      p_nivel_antes: parseNum(f.antes), p_nivel_depois: parseNum(f.depois), p_notas: f.notas,
      p_data: f.data, p_preco_custo: parseNum(f.preco_custo),
    }))
    onSaved()
    return 'Recepção registada'
  }
  return (
    <FormModal title="Registar recepção de combustível" onClose={onClose} onSubmit={save} submitLabel="Registar recepção">
      <Field label="Tanque"><Select required value={f.tank_id} onChange={set('tank_id')}>{tanks.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}</Select></Field>
      <div className="grid2">
        <Field label="Data"><Input type="date" required value={f.data} onChange={set('data')} /></Field>
        <Field label="Litros na factura"><Input required value={f.quantidade} onChange={set('quantidade')} inputMode="decimal" autoFocus /></Field>
      </div>
      <div className="grid2">
        <Field label="Fornecedor"><Input value={f.fornecedor} onChange={set('fornecedor')} /></Field>
        <Field label="Nº da factura Petromoc"><Input value={f.guia} onChange={set('guia')} /></Field>
      </div>
      <div className="grid2">
        <Field label="Vareta antes (L)" hint="Opcional"><Input value={f.antes} onChange={set('antes')} inputMode="decimal" /></Field>
        <Field label="Vareta depois (L)" hint="Opcional"><Input value={f.depois} onChange={set('depois')} inputMode="decimal" /></Field>
      </div>
      <Field label="Preço de compra por litro (MT)" hint={parseNum(f.preco_custo) && parseNum(f.quantidade) ? `Valor da compra: ${mt(parseNum(f.preco_custo) * parseNum(f.quantidade))}` : 'Deixa vazio para usar o preço de compra do produto (Configuração › Produtos e preços).'}>
        <Input value={f.preco_custo} onChange={set('preco_custo')} inputMode="decimal" />
      </Field>
      <Field label="Notas"><Textarea value={f.notas} onChange={set('notas')} /></Field>
    </FormModal>
  )
}

function DipForm({ tanks, onClose, onSaved }) {
  const [f, setF] = useState({ tank_id: tanks[0]?.id || '', nivel_medido: '', ajustar: false, notas: '' })
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const t = tanks.find(x => x.id === Number(f.tank_id))
  const med = parseNum(f.nivel_medido)
  async function save() {
    if (med == null) throw new Error('Indica o nível medido.')
    await q(supabase.from('tank_dips').insert({ tank_id: Number(f.tank_id), nivel_medido: med, ajustar: f.ajustar, notas: f.notas.trim() || null }))
    onSaved()
    return f.ajustar ? 'Medição registada e nível ajustado' : 'Medição registada'
  }
  return (
    <FormModal title="Registar medição do tanque" onClose={onClose} onSubmit={save} submitLabel="Registar medição">
      <Field label="Tanque"><Select required value={f.tank_id} onChange={set('tank_id')}>{tanks.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}</Select></Field>
      <Field label="Nível medido (L)"><Input required value={f.nivel_medido} onChange={set('nivel_medido')} inputMode="decimal" autoFocus /></Field>
      {t && <div className="note">Sistema: <b className="num">{lt(t.nivel_actual)}</b>{med != null && <> · diferença <b className={`num ${med - t.nivel_actual < 0 ? 'neg' : ''}`}>{lt(med - t.nivel_actual)}</b></>}</div>}
      <label className="check"><input type="checkbox" checked={f.ajustar} onChange={set('ajustar')} />Corrigir o nível do sistema para o valor medido</label>
      <Field label="Notas"><Textarea value={f.notas} onChange={set('notas')} /></Field>
    </FormModal>
  )
}

function Cycles({ cycles, sides, products }) {
  if (!cycles.length) return <section className="panel"><Empty title="Ainda sem ciclos">Um ciclo começa quando um tanque é ligado e termina na troca seguinte.</Empty></section>
  const pct = (perda, vend) => Number(vend) > 0 ? n2(Number(perda) / Number(vend) * 100) + '%' : '—'
  return (
    <section className="panel">
      <div className="panel-body muted" style={{ fontSize: 14 }}>Perda = nível ao ligar + recepções − litros tirados pelas bombas − sobra medida na troca. Positivo quer dizer que falta combustível.</div>
      <div className="table-wrap"><table className="t">
        <thead><tr><th>Tanque</th><th>Ligado</th><th>Desligado</th><th className="right">Ao ligar</th><th className="right">Recepções</th><th className="right">Bombas tiraram</th><th className="right">Sobra</th><th className="right">Perda</th><th className="right">%</th></tr></thead>
        <tbody>{cycles.map(c => {
          const aberto = !c.terminado_em
          const perda = Number(c.perda || 0)
          if (c.excluido) return (
            <tr key={c.id} className="cycle-off">
              <td><b>{c.tank_nome}</b><div style={{ fontSize: 12 }}>{sides[c.side_id]?.nome} · {products[c.product_id]?.nome}</div></td>
              <td className="num">{dtt(c.iniciado_em)}</td><td className="num">{dtt(c.terminado_em)}</td>
              <td colSpan={6}>{c.nota || 'Ciclo reiniciado'} — não conta para as perdas</td>
            </tr>
          )
          return (
            <tr key={c.id}>
              <td><b>{c.tank_nome}</b><div className="muted" style={{ fontSize: 12 }}>{sides[c.side_id]?.nome} · {products[c.product_id]?.nome}</div></td>
              <td className="num">{dtt(c.iniciado_em)}</td>
              <td className="num">{aberto ? <Tag kind="aberto">A trabalhar</Tag> : dtt(c.terminado_em)}</td>
              <td className="right num">{lt(c.nivel_inicial)}</td>
              <td className="right num">{aberto ? '—' : lt(c.entradas)}</td>
              <td className="right num">{lt(aberto ? c.vendido_ate_agora : c.vendido)}</td>
              <td className="right num">{aberto ? '—' : lt(c.sobra)}</td>
              <td className={`right num ${!aberto && perda > 0 ? 'neg' : !aberto && perda < 0 ? 'pos' : ''}`}><b>{aberto ? '—' : lt(perda)}</b></td>
              <td className="right num">{aberto ? '—' : pct(perda, c.vendido)}</td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </section>
  )
}

// Preparar o lado: níveis dos tanques, tanque a trabalhar e contadores numa só folha
function PrepareSideForm({ side, tanks, hoses, products, busy, onClose, onSaved }) {
  const ts = tanks.filter(t => t.side_id === side.id && t.activo)
  const hs = hoses.filter(h => h.side_id === side.id && h.activo)
  const prods = products.filter(p => ts.some(t => t.product_id === p.id))
  const [niveis, setNiveis] = useState({})
  const [activos, setActivos] = useState(() => Object.fromEntries(prods.map(p => [p.id, ts.find(t => t.product_id === p.id && t.estado === 'activo')?.id || ''])))
  const [conts, setConts] = useState(() => Object.fromEntries(hs.map(h => [h.id, String(h.leitura_actual)])))
  const [mans, setMans] = useState(() => Object.fromEntries(hs.map(h => [h.id, String(h.leitura_manual ?? 0)])))
  async function save() {
    const levels = [], counters = [], active = []
    for (const t of ts) {
      if (niveis[t.id] == null || niveis[t.id] === '') continue
      const v = parseNum(niveis[t.id])
      if (v == null || v < 0) throw new Error(`Nível inválido no ${t.nome}.`)
      levels.push({ tank_id: t.id, nivel: v })
    }
    for (const h of hs) {
      const v = parseNum(conts[h.id])
      if (v == null || v < 0) throw new Error(`Contador inválido em ${h.codigo}.`)
      if (v !== Number(h.leitura_actual)) counters.push({ id: h.id, leitura: v })
    }
    for (const p of prods) {
      if (!activos[p.id]) throw new Error(`Escolhe o tanque de ${p.nome} que está a trabalhar.`)
      active.push({ product_id: p.id, tank_id: Number(activos[p.id]) })
    }
    const manuais = []
    for (const h of hs) {
      const v = parseNum(mans[h.id])
      if (v == null || v < 0) throw new Error(`Contador manual inválido em ${h.codigo}.`)
      if (v !== Number(h.leitura_manual ?? 0)) manuais.push({ id: h.id, leitura_manual: v })
    }
    await q(supabase.rpc('prepare_side', { p_side_id: side.id, p_levels: levels, p_counters: counters, p_active: active }))
    if (manuais.length) await q(supabase.rpc('set_manual_counters', { p_items: manuais }))
    onSaved()
    return `${side.nome} preparado`
  }
  const bombas = [...new Set(hs.map(h => h.bomba))]
  return (
    <FormModal wide title={`Preparar ${side.nome}`} onClose={onClose} onSubmit={save} submitLabel={`Guardar e preparar ${side.nome}`}>
      {busy && <div className="note err">Há um turno aberto neste lado. Fecha-o antes de preparar.</div>}
      <p className="muted">Faz isto antes do primeiro turno, ou sempre que quiseres começar a contagem do zero. Os níveis ficam registados como medições e o controlo de perdas recomeça a partir daqui.</p>
      <h3>1. Tanques: nível na vareta e qual está a trabalhar</h3>
      {prods.map(p => (
        <div key={p.id} className="panel">
          <div className="panel-head"><span className="dot" style={{ background: p.cor }} /><b>{p.nome}</b></div>
          <div className="table-wrap"><table className="t prep-table"><tbody>
            {ts.filter(t => t.product_id === p.id).map(t => (
              <tr key={t.id}>
                <td><b>{t.nome}</b><div className="muted" style={{ fontSize: 12 }}>Sistema: {lt(t.nivel_actual)}</div></td>
                <td><Input inputMode="decimal" placeholder="Litros na vareta" aria-label={`Nível ${t.nome}`} value={niveis[t.id] ?? ''} onChange={e => setNiveis(x => ({ ...x, [t.id]: e.target.value }))} /></td>
                <td><label className="check"><input type="radio" name={`activo-${p.id}`} checked={String(activos[p.id]) === String(t.id)} onChange={() => setActivos(x => ({ ...x, [p.id]: t.id }))} />A trabalhar</label></td>
              </tr>
            ))}
          </tbody></table></div>
        </div>
      ))}
      <h3>2. Contadores das mangueiras (o que a bomba mostra agora)</h3>
      {bombas.map(b => (
        <div key={b} className="stack" style={{ gap: 6 }}>
          <b>{b}</b>
          <div className="grid2">
            {hs.filter(h => h.bomba === b).map(h => (
              <div key={h.id} className="manual-box" style={{ background: 'var(--surface)' }}>
                <b style={{ fontSize: 14 }}>{h.codigo} — {products.find(p => p.id === h.product_id)?.nome || ''}</b>
                <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  <Field label={`Electrónico ${h.codigo}`}><Input inputMode="decimal" value={conts[h.id]} onChange={e => setConts(x => ({ ...x, [h.id]: e.target.value }))} /></Field>
                  <Field label={`Manual ${h.codigo}`}><Input inputMode="decimal" value={mans[h.id]} onChange={e => setMans(x => ({ ...x, [h.id]: e.target.value }))} /></Field>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </FormModal>
  )
}

// Preço de compra de uma recepção (o admin completa com a fatura da Petromoc)
function PriceForm({ delivery, tank, product, onClose, onSaved }) {
  const [v, setV] = useState(delivery.preco_custo ?? '')
  const p = parseNum(v)
  async function save() {
    if (!p || p <= 0) throw new Error('Indica o preço de compra por litro.')
    await q(supabase.from('tank_deliveries').update({ preco_custo: p }).eq('id', delivery.id))
    onSaved()
    return 'Preço de compra guardado'
  }
  return (
    <FormModal title="Preço de compra" onClose={onClose} onSubmit={save} submitLabel="Guardar preço">
      <div className="note">{tank?.nome} · {product?.nome} · <b className="num">{lt(delivery.quantidade)}</b> · {dt(delivery.data)}{delivery.guia ? ` · guia ${delivery.guia}` : ''}</div>
      <Field label="Preço de compra por litro (MT)" hint={p ? `Valor da compra: ${mt(p * Number(delivery.quantidade))}` : 'Da fatura da Petromoc.'}>
        <Input className="big" autoFocus value={v} onChange={e => setV(e.target.value)} inputMode="decimal" />
      </Field>
    </FormModal>
  )
}
