import { supabase, q } from './supabase.js'

export const getProducts = () => q(supabase.from('products').select('*').order('ordem').order('nome'))
export const getSides = () => q(supabase.from('sides').select('*').order('ordem').order('nome'))
export const getServiceTypes = () => q(supabase.from('service_types').select('*').order('area_tipo').order('ordem').order('nome'))
export const ICONE_AREA = { combustivel: 'pump', loja: 'shop', oleos: 'oil', gas: 'gas', lavagem: 'drop', recauchutagem: 'tyre' }
export const TIPOS_AREA = { combustivel: 'Bombas', loja: 'Loja', oleos: 'Óleos', gas: 'Gás', lavagem: 'Lavagem', recauchutagem: 'Recauchutagem' }
export const getTanks = () => q(supabase.from('tanks').select('*').order('nome'))
export const getHoses = () => q(supabase.from('hoses').select('*').order('ordem').order('codigo'))
export const getClients = () => q(supabase.from('clients').select('*').order('nome'))
export const getProfiles = () => q(supabase.from('profiles').select('*').order('nome'))
export const getSettings = () => q(supabase.from('app_settings').select('*').eq('id', 1).maybeSingle())

export const byId = (list) => Object.fromEntries((list || []).map(x => [x.id, x]))

export async function shiftTotals(shiftId) {
  const r = await q(supabase.rpc('shift_totals', { p_shift_id: shiftId }))
  return (r && r[0]) || { total_bomba: 0, total_outras: 0, total_credito: 0, total_esperado: 0, total_declarado: 0, diferenca: 0 }
}

// Carrega tudo o que um turno precisa
export async function loadShift(id) {
  const [shift, readings, credit, other, cash, switches, services, priceChanges, gas] = await Promise.all([
    q(supabase.from('shifts').select('*').eq('id', id).single()),
    q(supabase.from('shift_readings').select('*').eq('shift_id', id).order('id')),
    q(supabase.from('credit_sales').select('*').eq('shift_id', id).order('created_at')),
    q(supabase.from('other_sales').select('*').eq('shift_id', id).order('created_at')),
    q(supabase.from('cash_entries').select('*').eq('shift_id', id).order('created_at')),
    q(supabase.from('tank_switches').select('*, switch_readings(*)').eq('shift_id', id).order('feito_em')),
    q(supabase.from('area_services').select('*').eq('shift_id', id).order('created_at')),
    q(supabase.from('shift_price_changes').select('*').eq('shift_id', id).order('id')),
    q(supabase.from('gas_movements').select('*').eq('shift_id', id).order('created_at')),
  ])
  const tanksToDip = readings.length ? await q(supabase.rpc('tanks_to_dip', { p_shift_id: id })).catch(() => []) : []
  // Mudanças de preço de cada mangueira (os litros depois contam ao preço novo)
  for (const r of readings) r.mudancas = priceChanges.filter(c => c.hose_id === r.hose_id)
  const totals = shift.estado === 'aberto' ? await shiftTotals(id) : shift
  // Mangueiras pela ordem da bomba
  const hoses = byId(await getHoses())
  // Primeiro o gasóleo (diesel) pela ordem das bombas, depois a gasolina
  const prods = byId(await getProducts())
  const grupo = (r) => /gas[oó]leo|diesel/i.test(prods[r.product_id]?.nome || '') ? 0 : 1
  readings.sort((a, b) => grupo(a) - grupo(b) || (hoses[a.hose_id]?.ordem ?? 0) - (hoses[b.hose_id]?.ordem ?? 0) ||
    String(hoses[a.hose_id]?.codigo).localeCompare(String(hoses[b.hose_id]?.codigo)))
  // Último contador registado numa troca de tanque, por mangueira
  const lastSwitch = {}
  for (const sw of switches) for (const r of sw.switch_readings || []) lastSwitch[r.hose_id] = Number(r.leitura)
  return { shift, readings, credit, other, cash, totals, switches, lastSwitch, services, priceChanges, tanksToDip, gas }
}

// Valor de uma mangueira com as mudanças de preço do turno: litros × preço da abertura + ajustes
export function valorLeitura(r, final) {
  if (final == null) return null
  const base = (final - Number(r.leitura_inicial)) * Number(r.preco)
  return base + (r.mudancas || []).reduce((a, c) => a + Math.max(final - Number(c.leitura), 0) * (Number(c.preco_depois) - Number(c.preco_antes)), 0)
}
// Botijas de gás: nomes dos movimentos
export const GAS_TIPOS = {
  troca: 'Troca (recarga)', venda_cheia: 'Botija cheia nova', venda_vazia: 'Botija vazia vendida', compra_vazia: 'Vazia comprada',
  entrada_troca: 'Fornecedor: troca', entrada_nova: 'Fornecedor: botijas novas', ajuste: 'Ajuste de stock',
}
export const precoActual = (r) => r.mudancas?.length ? Number(r.mudancas[r.mudancas.length - 1].preco_depois) : Number(r.preco)
