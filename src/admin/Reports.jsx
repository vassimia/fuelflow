import { useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getProducts, getProfiles, getClients, getHoses, getTanks, getSides, byId } from '../lib/refs.js'
import { mt, lt, n2, dt, monthStart, monthEnd, today, toISODate, dayStart, dayEnd, downloadCSV, addDays } from '../lib/format.js'
import { MapaDoc, MAPA_COLUNAS } from '../components/Docs.jsx'
import { getSettings } from '../lib/refs.js'
import { PageHead, Loading, ErrorNote, Empty, Btn, Field, Input, Select, printDoc } from '../components/ui.jsx'

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

export default function Reports() {
  const [per, setPer] = useState({ de: monthStart(), ate: today() })
  const { data, loading, error, reload } = useData(async () => {
    const [products, profiles, clients, hoses, tanks, shifts, sales, payments, deliveries, sides, usage, precosAntes] = await Promise.all([
      getProducts(), getProfiles(), getClients(), getHoses(), getTanks(),
      q(supabase.from('shifts').select('*').neq('estado', 'aberto').gte('fechado_em', dayStart(per.de)).lte('fechado_em', dayEnd(per.ate))),
      q(supabase.from('credit_sales').select('client_id, product_id, quantidade, total').gte('data', per.de).lte('data', per.ate)),
      q(supabase.from('payments').select('client_id, valor').gte('data', per.de).lte('data', per.ate)),
      q(supabase.from('tank_deliveries').select('tank_id, quantidade, preco_custo, data').gte('data', per.de).lte('data', per.ate)),
      getSides(),
      q(supabase.from('tank_usage').select('tank_id, litros').gte('created_at', dayStart(per.de)).lte('created_at', dayEnd(per.ate))),
      // último preço de compra conhecido (para meses sem compras)
      q(supabase.from('tank_deliveries').select('tank_id, preco_custo, data').not('preco_custo', 'is', null).lt('data', per.de).order('data', { ascending: false }).limit(100)),
    ])
    const ids = shifts.map(s => s.id)
    let readings = [], other = [], services = []
    for (const part of chunk(ids, 150)) {
      const [r, o, sv] = await Promise.all([
        q(supabase.from('shift_readings').select('shift_id, hose_id, product_id, litros, valor').in('shift_id', part)),
        q(supabase.from('other_sales').select('shift_id, product_id, quantidade, total').in('shift_id', part)),
        q(supabase.from('area_services').select('shift_id, service_type_id, descricao, feito_por, quantidade, valor').in('shift_id', part)),
      ])
      readings = readings.concat(r); other = other.concat(o); services = services.concat(sv)
    }
    return { products, profiles, clients, hoses, tanks, shifts, readings, other, sales, payments, deliveries, sides, usage, services, precosAntes }
  }, [per.de, per.ate])

  const set = (k) => (e) => setPer(p => ({ ...p, [k]: e.target.value }))
  const head = (
    <>
      <PageHead title="Relatórios" sub="Com base nos turnos fechados no período." />
      <div className="panel panel-body row" style={{ alignItems: 'flex-end' }}>
        <Field label="De"><Input type="date" value={per.de} onChange={set('de')} /></Field>
        <Field label="Até"><Input type="date" value={per.ate} onChange={set('ate')} /></Field>
      </div>
    </>
  )
  if (loading && !data) return <div className="stack">{head}<Loading /></div>
  if (error) return <div className="stack">{head}<ErrorNote error={error} onRetry={reload} /></div>

  const { products, profiles, clients, hoses, tanks, shifts, readings, other, sales, payments, deliveries, sides, usage, services, precosAntes } = data
  const prod = byId(products), prof = byId(profiles), cli = byId(clients), hose = byId(hoses)
  const tag = `${per.de}_${per.ate}`

  // 1. Por produto
  const porProd = {}
  const addP = (pid, qtd, val) => { porProd[pid] = porProd[pid] || { qtd: 0, valor: 0 }; porProd[pid].qtd += Number(qtd); porProd[pid].valor += Number(val) }
  readings.forEach(r => addP(r.product_id, r.litros, r.valor))
  other.forEach(o => addP(o.product_id, o.quantidade, o.total))
  const prodRows = Object.entries(porProd).sort((a, b) => b[1].valor - a[1].valor)
  const totVendas = prodRows.reduce((a, [, v]) => a + v.valor, 0)

  // 2. Por dia
  const dayOf = Object.fromEntries(shifts.map(s => [s.id, toISODate(s.fechado_em)]))
  const fuels = products.filter(p => p.tipo === 'combustivel')
  const porDia = {}
  readings.forEach(r => {
    const d = dayOf[r.shift_id]; porDia[d] = porDia[d] || { valor: 0, l: {} }
    porDia[d].l[r.product_id] = (porDia[d].l[r.product_id] || 0) + Number(r.litros); porDia[d].valor += Number(r.valor)
  })
  other.forEach(o => { const d = dayOf[o.shift_id]; porDia[d] = porDia[d] || { valor: 0, l: {} }; porDia[d].valor += Number(o.total) })
  const dias = Object.keys(porDia).sort()

  // 2b. Por lado
  const sideOf = Object.fromEntries(shifts.map(s => [s.id, s.side_id]))
  const porLado = Object.fromEntries(sides.map(x => [x.id, { n: 0, vendas: 0, credito: 0, dif: 0, l: {} }]))
  shifts.forEach(s => { const o = porLado[s.side_id]; if (!o) return; o.n++; o.vendas += Number(s.total_bomba) + Number(s.total_outras); o.credito += Number(s.total_credito); o.dif += Number(s.diferenca) })
  readings.forEach(r => { const o = porLado[sideOf[r.shift_id]]; if (o) o.l[r.product_id] = (o.l[r.product_id] || 0) + Number(r.litros) })

  // 2c. Serviços (Lavagem, Recauchutagem) por tipo e por trabalhador
  const sideTipo = Object.fromEntries(sides.map(x => [x.id, x.tipo]))
  const svc = services.filter(x => ['lavagem', 'recauchutagem'].includes(sideTipo[sideOf[x.shift_id]]))
  const porServico = {}, porTrab = {}
  svc.forEach(x => {
    const k = sideTipo[sideOf[x.shift_id]] + '|' + (x.descricao || 'Outro')
    porServico[k] = porServico[k] || { n: 0, valor: 0 }; porServico[k].n += Number(x.quantidade); porServico[k].valor += Number(x.valor)
    const w = (x.feito_por || '—') + '|' + sideTipo[sideOf[x.shift_id]]
    porTrab[w] = porTrab[w] || { n: 0, valor: 0 }; porTrab[w].n += Number(x.quantidade); porTrab[w].valor += Number(x.valor)
  })
  const TIPO_NOME = { lavagem: 'Lavagem', recauchutagem: 'Recauchutagem' }

  // 3. Por operador
  const porOp = {}
  shifts.forEach(s => {
    const o = porOp[s.operador_id] = porOp[s.operador_id] || { n: 0, vendas: 0, credito: 0, dif: 0, faltas: 0 }
    o.n++; o.vendas += Number(s.total_bomba) + Number(s.total_outras); o.credito += Number(s.total_credito); o.dif += Number(s.diferenca)
    if (Number(s.diferenca) < 0) o.faltas++
  })

  // 4. Crédito por cliente
  const porCli = {}
  sales.forEach(s => { porCli[s.client_id] = porCli[s.client_id] || { cred: 0, pago: 0 }; porCli[s.client_id].cred += Number(s.total) })
  payments.forEach(p => { porCli[p.client_id] = porCli[p.client_id] || { cred: 0, pago: 0 }; porCli[p.client_id].pago += Number(p.valor) })
  const cliRows = Object.entries(porCli).sort((a, b) => b[1].cred - a[1].cred)

  // 4b. Compras e margem do combustível: custo médio das compras do período (ou o último preço conhecido)
  const tankProd = Object.fromEntries(tanks.map(t => [t.id, t.product_id]))
  const margem = products.filter(p => p.tipo === 'combustivel').map(p => {
    const comp = deliveries.filter(d => tankProd[d.tank_id] === p.id)
    const litrosComp = comp.reduce((a, d) => a + Number(d.quantidade), 0)
    const comPreco = comp.filter(d => d.preco_custo != null)
    const lp = comPreco.reduce((a, d) => a + Number(d.quantidade), 0)
    const valorComp = comPreco.reduce((a, d) => a + Number(d.quantidade) * Number(d.preco_custo), 0)
    const anterior = precosAntes.find(d => tankProd[d.tank_id] === p.id)
    const custo = lp > 0 ? valorComp / lp : anterior ? Number(anterior.preco_custo) : null
    const vend = readings.filter(r => r.product_id === p.id)
    const litros = vend.reduce((a, r) => a + Number(r.litros), 0)
    const vendas = vend.reduce((a, r) => a + Number(r.valor), 0)
    const custoVendas = custo != null ? litros * custo : null
    return { p, litrosComp, valorComp, semPreco: comp.length - comPreco.length, custo, origemCusto: lp > 0 ? 'período' : anterior ? 'último preço' : null, litros, vendas, custoVendas, margem: custoVendas != null ? vendas - custoVendas : null }
  }).filter(m => m.litros || m.litrosComp)
  const margemTotal = margem.reduce((a, m) => a + (m.margem ?? 0), 0)
  const semPrecoTotal = margem.reduce((a, m) => a + m.semPreco, 0)

  // 5. Stock por tanque
  const saidas = {}
  usage.forEach(u => { saidas[u.tank_id] = (saidas[u.tank_id] || 0) + Number(u.litros) })
  const entradas = {}
  deliveries.forEach(d => { entradas[d.tank_id] = (entradas[d.tank_id] || 0) + Number(d.quantidade) })

  return (
    <div className="stack" style={{ gap: 18 }}>
      {head}
      <div className="figures">
        <div><div className="v">{mt(totVendas)}</div><div className="l">Vendas totais</div></div>
        <div><div className="v">{lt(readings.reduce((a, r) => a + Number(r.litros), 0))}</div><div className="l">Litros vendidos</div></div>
        <div><div className="v">{mt(sales.reduce((a, s) => a + Number(s.total), 0))}</div><div className="l">Vendido a crédito</div></div>
        <div><div className="v">{shifts.length}</div><div className="l">Turnos fechados</div></div>
      </div>

      <MapaMensal />

      <Section title="Compras e margem do combustível" onCSV={() => downloadCSV(`margem_${tag}.csv`, [['Produto', 'Litros comprados', 'Valor das compras', 'Custo médio/L', 'Litros vendidos', 'Vendas', 'Custo das vendas', 'Margem bruta', 'Margem/L'], ...margem.map(m => [m.p.nome, m.litrosComp, m.valorComp, m.custo ?? '', m.litros, m.vendas, m.custoVendas ?? '', m.margem ?? '', m.custo != null && m.litros ? m.margem / m.litros : ''])])}>
        {margem.length === 0 ? <div className="panel-body muted">Sem vendas nem compras de combustível no período.</div> : <>
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Produto</th><th className="right">Comprado</th><th className="right">Custo médio/L</th><th className="right">Vendido</th><th className="right">Vendas</th><th className="right">Custo das vendas</th><th className="right">Margem bruta</th><th className="right">Margem/L</th></tr></thead>
            <tbody>{margem.map(m => (
              <tr key={m.p.id}>
                <td><span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: m.p.cor }} /><b>{m.p.nome}</b></span></td>
                <td className="right num">{lt(m.litrosComp)}<div className="muted" style={{ fontSize: 12 }}>{mt(m.valorComp)}{m.semPreco ? ` · ${m.semPreco} sem preço` : ''}</div></td>
                <td className="right num">{m.custo != null ? n2(m.custo) : <span className="muted">sem preço</span>}{m.origemCusto === 'último preço' && <div className="muted" style={{ fontSize: 12 }}>último preço</div>}</td>
                <td className="right num">{lt(m.litros)}</td>
                <td className="right num">{mt(m.vendas)}</td>
                <td className="right num">{m.custoVendas != null ? mt(m.custoVendas) : '—'}</td>
                <td className={`right num ${m.margem != null && m.margem < 0 ? 'neg' : ''}`}><b>{m.margem != null ? mt(m.margem) : '—'}</b></td>
                <td className="right num">{m.margem != null && m.litros ? n2(m.margem / m.litros) : '—'}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={6}>Margem bruta do combustível</td><td className="right num">{mt(margemTotal)}</td><td /></tr></tfoot>
          </table></div>
          <div className="panel-body muted" style={{ fontSize: 13, paddingTop: 10 }}>
            Custo médio = preço médio das compras do período (ou o último preço, se não houve compras). Ainda não desconta perdas dos tanques nem despesas.
            {semPrecoTotal > 0 && <b className="neg"> Há {semPrecoTotal} recepção(ões) sem preço no período: completa em Tanques e stock.</b>}
          </div>
        </>}
      </Section>

      <Section title="Por área" onCSV={() => downloadCSV(`areas_${tag}.csv`, [['Área', 'Turnos', ...fuels.map(p => p.nome + ' (L)'), 'Vendas', 'Crédito', 'Diferença'], ...sides.map(x => [x.nome, porLado[x.id].n, ...fuels.map(p => porLado[x.id].l[p.id] || 0), porLado[x.id].vendas, porLado[x.id].credito, porLado[x.id].dif])])}>
        <table className="t"><thead><tr><th>Área</th><th className="right">Turnos</th>{fuels.map(p => <th key={p.id} className="right">{p.nome}</th>)}<th className="right">Vendas</th><th className="right">Crédito</th><th className="right">Diferença</th></tr></thead>
          <tbody>{sides.map(x => { const o = porLado[x.id]; return (
            <tr key={x.id}><td><b>{x.nome}</b></td><td className="right num">{o.n}</td>{fuels.map(p => <td key={p.id} className="right num">{lt(o.l[p.id] || 0)}</td>)}
              <td className="right num"><b>{mt(o.vendas)}</b></td><td className="right num">{mt(o.credito)}</td><td className={`right num ${o.dif < 0 ? 'neg' : ''}`}><b>{mt(o.dif)}</b></td></tr>) })}</tbody></table>
      </Section>

      {svc.length > 0 && (
        <div className="grid2" style={{ alignItems: 'start' }}>
          <Section title="Serviços por tipo" onCSV={() => downloadCSV(`servicos_${tag}.csv`, [['Área', 'Serviço', 'Quantidade', 'Valor'], ...Object.entries(porServico).map(([k, v]) => [TIPO_NOME[k.split('|')[0]], k.split('|')[1], v.n, v.valor])])}>
            <table className="t"><thead><tr><th>Serviço</th><th className="right">Qtd</th><th className="right">Valor</th></tr></thead>
              <tbody>{Object.entries(porServico).sort((a, b) => b[1].valor - a[1].valor).map(([k, v]) => (
                <tr key={k}><td>{k.split('|')[1]}<div className="muted" style={{ fontSize: 12 }}>{TIPO_NOME[k.split('|')[0]]}</div></td><td className="right num">{n2(v.n)}</td><td className="right num"><b>{mt(v.valor)}</b></td></tr>))}</tbody></table>
          </Section>
          <Section title="Serviços por trabalhador" onCSV={() => downloadCSV(`trabalhadores_${tag}.csv`, [['Trabalhador', 'Área', 'Serviços', 'Valor'], ...Object.entries(porTrab).map(([k, v]) => [k.split('|')[0], TIPO_NOME[k.split('|')[1]], v.n, v.valor])])}>
            <table className="t"><thead><tr><th>Trabalhador</th><th className="right">Serviços</th><th className="right">Valor</th></tr></thead>
              <tbody>{Object.entries(porTrab).sort((a, b) => b[1].valor - a[1].valor).map(([k, v]) => (
                <tr key={k}><td><b>{k.split('|')[0]}</b><div className="muted" style={{ fontSize: 12 }}>{TIPO_NOME[k.split('|')[1]]}</div></td><td className="right num">{n2(v.n)}</td><td className="right num"><b>{mt(v.valor)}</b></td></tr>))}</tbody></table>
          </Section>
        </div>
      )}

      <Section title="Vendas por produto" onCSV={() => downloadCSV(`vendas_produto_${tag}.csv`, [['Produto', 'Quantidade', 'Unidade', 'Valor'], ...prodRows.map(([pid, v]) => [prod[pid]?.nome, v.qtd, prod[pid]?.unidade, v.valor])])}>
        {prodRows.length === 0 ? <Empty title="Sem vendas no período" /> : (
          <table className="t"><thead><tr><th>Produto</th><th className="right">Quantidade</th><th className="right">Valor</th><th className="right">% do total</th></tr></thead>
            <tbody>{prodRows.map(([pid, v]) => <tr key={pid}><td><span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: prod[pid]?.cor }} />{prod[pid]?.nome}</span></td>
              <td className="right num">{n2(v.qtd)} {prod[pid]?.unidade}</td><td className="right num"><b>{mt(v.valor)}</b></td>
              <td className="right num">{totVendas ? n2(v.valor / totVendas * 100) : 0}%</td></tr>)}</tbody></table>
        )}
      </Section>

      <Section title="Vendas por dia" onCSV={() => downloadCSV(`vendas_dia_${tag}.csv`, [['Dia', ...fuels.map(p => p.nome + ' (L)'), 'Valor'], ...dias.map(d => [d, ...fuels.map(p => porDia[d].l[p.id] || 0), porDia[d].valor])])}>
        {dias.length === 0 ? <Empty title="Sem vendas no período" /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Dia</th>{fuels.map(p => <th key={p.id} className="right">{p.nome}</th>)}<th className="right">Valor</th></tr></thead>
            <tbody>{dias.map(d => <tr key={d}><td className="num">{dt(d)}</td>{fuels.map(p => <td key={p.id} className="right num">{porDia[d].l[p.id] ? lt(porDia[d].l[p.id]) : '—'}</td>)}<td className="right num"><b>{mt(porDia[d].valor)}</b></td></tr>)}</tbody></table></div>
        )}
      </Section>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <Section title="Por operador" onCSV={() => downloadCSV(`operadores_${tag}.csv`, [['Operador', 'Turnos', 'Vendas', 'Crédito', 'Diferença', 'Turnos com falta'], ...Object.entries(porOp).map(([id, o]) => [prof[id]?.nome, o.n, o.vendas, o.credito, o.dif, o.faltas])])}>
          {Object.keys(porOp).length === 0 ? <Empty title="Sem turnos fechados" /> : (
            <table className="t"><thead><tr><th>Operador</th><th className="right">Turnos</th><th className="right">Vendas</th><th className="right">Diferença</th></tr></thead>
              <tbody>{Object.entries(porOp).map(([id, o]) => <tr key={id}><td><b>{prof[id]?.nome}</b>{o.faltas > 0 && <div className="neg" style={{ fontSize: 12 }}>{o.faltas} turno(s) com falta</div>}</td>
                <td className="right num">{o.n}</td><td className="right num">{mt(o.vendas)}</td><td className={`right num ${o.dif < 0 ? 'neg' : ''}`}><b>{mt(o.dif)}</b></td></tr>)}</tbody></table>
          )}
        </Section>

        <Section title="Stock por tanque" onCSV={() => downloadCSV(`stock_${tag}.csv`, [['Tanque', 'Entradas', 'Saídas (bombas)', 'Nível actual'], ...tanks.map(t => [t.nome, entradas[t.id] || 0, saidas[t.id] || 0, t.nivel_actual])])}>
          {tanks.length === 0 ? <Empty title="Sem tanques" /> : (
            <table className="t"><thead><tr><th>Tanque</th><th className="right">Entradas</th><th className="right">Saídas</th><th className="right">Nível actual</th></tr></thead>
              <tbody>{tanks.map(t => <tr key={t.id}><td>{t.nome} <span className="muted">{sides.find(x => x.id === t.side_id)?.nome}</span></td><td className="right num pos">{lt(entradas[t.id] || 0)}</td><td className="right num">{lt(saidas[t.id] || 0)}</td><td className="right num"><b>{lt(t.nivel_actual)}</b></td></tr>)}</tbody></table>
          )}
        </Section>
      </div>

      <Section title="Crédito por cliente" onCSV={() => downloadCSV(`credito_clientes_${tag}.csv`, [['Cliente', 'Abastecido a crédito', 'Pago no período'], ...cliRows.map(([id, v]) => [cli[id]?.nome, v.cred, v.pago])])}>
        {cliRows.length === 0 ? <Empty title="Sem movimentos de crédito no período" /> : (
          <table className="t"><thead><tr><th>Cliente</th><th className="right">Abastecido a crédito</th><th className="right">Pago no período</th></tr></thead>
            <tbody>{cliRows.map(([id, v]) => <tr key={id}><td><a href={`#/clientes/${id}`}>{cli[id]?.nome}</a></td><td className="right num">{mt(v.cred)}</td><td className="right num pos">{mt(v.pago)}</td></tr>)}</tbody></table>
        )}
      </Section>
    </div>
  )
}

function Section({ title, onCSV, children }) {
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2><div className="spacer" /><Btn small variant="ghost" icon="download" onClick={onCSV}>CSV</Btn></div>
      <div className="table-wrap">{children}</div>
    </section>
  )
}

// ---------------------------------------------------------------- Mapa mensal para as Finanças
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
function MapaMensal() {
  const [mes, setMes] = useState(() => today().slice(0, 7))
  const de = mes + '-01'
  const ate = monthEnd(new Date(de + 'T12:00:00'))
  const mesNome = `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`
  const { data, loading, error, reload } = useData(async () => {
    const [products, sides, settings, shifts] = await Promise.all([
      getProducts(), getSides(), getSettings(),
      q(supabase.from('shifts').select('id, side_id, fechado_em').neq('estado', 'aberto').gte('fechado_em', dayStart(de)).lte('fechado_em', dayEnd(ate))),
    ])
    const ids = shifts.map(s => s.id)
    let readings = [], other = [], services = [], gas = []
    for (const part of chunk(ids, 150)) {
      const [r, o, sv, g] = await Promise.all([
        q(supabase.from('shift_readings').select('shift_id, product_id, litros, valor').in('shift_id', part)),
        q(supabase.from('other_sales').select('shift_id, total').in('shift_id', part)),
        q(supabase.from('area_services').select('shift_id, valor').in('shift_id', part)),
        q(supabase.from('gas_movements').select('shift_id, valor').in('shift_id', part).gt('valor', 0)),
      ])
      readings = readings.concat(r); other = other.concat(o); services = services.concat(sv); gas = gas.concat(g)
    }
    return { products, sides, settings, shifts, readings, other, services, gas }
  }, [de, ate])

  if (loading && !data) return <section className="panel"><Loading /></section>
  if (error) return <section className="panel panel-body"><ErrorNote error={error} onRetry={reload} /></section>

  const prod = byId(data.products), lado = byId(data.sides)
  const combustivel = (pid) => /gas[oó]leo|diesel/i.test(prod[pid]?.nome || '') ? 'diesel' : 'gasolina'
  const turno = Object.fromEntries(data.shifts.map(s => [s.id, { dia: toISODate(s.fechado_em), tipo: lado[s.side_id]?.tipo }]))
  const vazio = () => ({ diesel: 0, gasolina: 0, recauchutagem: 0, lavagem: 0, oleos: 0, gas: 0, loja: 0, total: 0, litros: { diesel: 0, gasolina: 0 } })
  const porDia = {}
  for (let d = de; d <= ate; d = addDays(d, 1)) porDia[d] = { dia: d, ...vazio() }
  const somar = (shiftId, col, valor, litros) => {
    const t = turno[shiftId]; if (!t || !porDia[t.dia]) return
    porDia[t.dia][col] += Number(valor || 0); porDia[t.dia].total += Number(valor || 0)
    if (litros != null) porDia[t.dia].litros[col] += Number(litros)
  }
  data.readings.forEach(r => somar(r.shift_id, combustivel(r.product_id), r.valor, r.litros))
  data.other.forEach(o => { const t = turno[o.shift_id]; somar(o.shift_id, t?.tipo === 'oleos' ? 'oleos' : 'loja', o.total) })
  data.gas.forEach(m => somar(m.shift_id, 'gas', m.valor))
  data.services.forEach(x => { const t = turno[x.shift_id]; if (t && ['recauchutagem', 'lavagem', 'loja'].includes(t.tipo)) somar(x.shift_id, t.tipo, x.valor) })
  const dias = Object.values(porDia)
  const totais = dias.reduce((a, d) => {
    for (const [k] of MAPA_COLUNAS) a[k] += d[k]
    a.total += d.total; a.litros.diesel += d.litros.diesel; a.litros.gasolina += d.litros.gasolina
    return a
  }, vazio())

  const csv = () => downloadCSV(`mapa_vendas_${mes}.csv`, [
    ['Dia', 'Diesel (L)', 'Diesel (MT)', 'Gasolina (L)', 'Gasolina (MT)', 'Recauchutagem', 'Lavagem', 'Óleos', 'Gás', 'Loja', 'Total do dia'],
    ...dias.map(d => [d.dia, d.litros.diesel, d.diesel, d.litros.gasolina, d.gasolina, d.recauchutagem, d.lavagem, d.oleos, d.gas, d.loja, d.total]),
    ['Total do mês', totais.litros.diesel, totais.diesel, totais.litros.gasolina, totais.gasolina, totais.recauchutagem, totais.lavagem, totais.oleos, totais.gas, totais.loja, totais.total],
  ])
  const v = (x) => (x ? n2(x) : <span className="muted">—</span>)
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Mapa mensal para as Finanças</h2><div className="spacer" />
        <Field label="Mês"><Input type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} style={{ minHeight: 36 }} /></Field>
        <Btn small variant="ghost" icon="download" onClick={csv}>CSV</Btn>
        <Btn small icon="print" onClick={() => printDoc(<MapaDoc settings={data.settings} mesNome={mesNome} dias={dias} totais={totais} />)}>Imprimir mapa</Btn>
      </div>
      <div className="table-wrap" style={{ maxHeight: 520 }}><table className="t compact">
        <thead><tr><th>Dia</th><th className="right">Diesel (L)</th><th className="right">Diesel</th><th className="right">Gasolina (L)</th><th className="right">Gasolina</th><th className="right">Recauchutagem</th><th className="right">Lavagem</th><th className="right">Óleos</th><th className="right">Gás</th><th className="right">Loja</th><th className="right">Total do dia</th></tr></thead>
        <tbody>{dias.map(d => (
          <tr key={d.dia}>
            <td className="num">{dt(d.dia)}</td>
            <td className="right num">{v(d.litros.diesel)}</td><td className="right num">{v(d.diesel)}</td>
            <td className="right num">{v(d.litros.gasolina)}</td><td className="right num">{v(d.gasolina)}</td>
            <td className="right num">{v(d.recauchutagem)}</td><td className="right num">{v(d.lavagem)}</td>
            <td className="right num">{v(d.oleos)}</td><td className="right num">{v(d.gas)}</td><td className="right num">{v(d.loja)}</td>
            <td className="right num"><b>{v(d.total)}</b></td>
          </tr>
        ))}</tbody>
        <tfoot><tr>
          <td>Total do mês</td>
          <td className="right num">{n2(totais.litros.diesel)}</td><td className="right num">{mt(totais.diesel)}</td>
          <td className="right num">{n2(totais.litros.gasolina)}</td><td className="right num">{mt(totais.gasolina)}</td>
          <td className="right num">{mt(totais.recauchutagem)}</td><td className="right num">{mt(totais.lavagem)}</td>
          <td className="right num">{mt(totais.oleos)}</td><td className="right num">{mt(totais.gas)}</td><td className="right num">{mt(totais.loja)}</td>
          <td className="right num">{mt(totais.total)}</td>
        </tr></tfoot>
      </table></div>
      <div className="panel-body muted" style={{ fontSize: 13, paddingTop: 10 }}>Vendas dos turnos fechados em cada dia, com IVA. Diesel e gasolina incluem as vendas a crédito. O Posto AMAD entra no diesel e na gasolina. No gás contam as trocas e as botijas vendidas (as vazias compradas são despesa e não entram).</div>
    </section>
  )
}
