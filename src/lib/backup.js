// Cópia de segurança: descarrega todos os dados do FuelFlow para um ficheiro Excel,
// com uma folha por tabela. Só o admin consegue ler tudo (as regras da base de dados garantem isso).
import { supabase } from './supabase.js'

export const TABELAS = [
  ['clients', 'Clientes'],
  ['credit_sales', 'Lançamentos a crédito'],
  ['payments', 'Pagamentos'],
  ['invoices', 'Resumos de consumo'],
  ['shifts', 'Turnos'],
  ['shift_readings', 'Leituras dos turnos'],
  ['cash_entries', 'Valores entregues'],
  ['other_sales', 'Outras vendas'],
  ['gas_movements', 'Botijas de gás'],
  ['gas_counts', 'Contagens de botijas'],
  ['area_services', 'Serviços feitos'],
  ['tank_deliveries', 'Recepções'],
  ['tank_dips', 'Medições'],
  ['tank_switches', 'Trocas de tanque'],
  ['switch_readings', 'Leituras das trocas'],
  ['tank_cycles', 'Ciclos dos tanques'],
  ['tank_usage', 'Saídas dos tanques'],
  ['tanks', 'Tanques'],
  ['hoses', 'Mangueiras'],
  ['sides', 'Áreas'],
  ['products', 'Produtos'],
  ['price_history', 'Histórico de preços'],
  ['service_types', 'Tipos de serviço'],
  ['profiles', 'Utilizadores'],
  ['app_settings', 'Dados da empresa'],
]

const ORDEM = { switch_readings: 'switch_id' }   // tabela sem coluna id
const CHAVE = 'ff-backup-last'
export function ultimaCopia() { try { return localStorage.getItem(CHAVE) } catch { return null } }
export function diasDesdeCopia() {
  const d = ultimaCopia()
  return d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null
}

async function lerTudo(tabela) {
  const linhas = []
  const passo = 1000
  for (let de = 0; ; de += passo) {
    const { data, error } = await supabase.from(tabela).select('*').order(ORDEM[tabela] || 'id').range(de, de + passo - 1)
    if (error) throw new Error(`${tabela}: ${error.message}`)
    linhas.push(...data)
    if (data.length < passo) break
  }
  return linhas
}

function celula(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return { value: v, type: Number }
  if (typeof v === 'boolean') return { value: v ? 'sim' : 'não', type: String }
  if (typeof v === 'object') return { value: JSON.stringify(v), type: String }
  return { value: String(v), type: String }
}

// onProgress(feitas, total, nome) vai sendo chamado para mostrar o progresso
export async function descarregarCopia(empresa, onProgress) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const folhas = []
  const resumo = []
  for (let i = 0; i < TABELAS.length; i++) {
    const [tabela, nome] = TABELAS[i]
    onProgress?.(i, TABELAS.length, nome)
    const linhas = await lerTudo(tabela)
    const colunas = [...new Set(linhas.flatMap(l => Object.keys(l)))]
    const dados = [
      colunas.map(c => ({ value: c, fontWeight: 'bold' })),
      ...linhas.map(l => colunas.map(c => celula(l[c]))),
    ]
    if (!colunas.length) dados.push([{ value: 'Sem registos' }])
    folhas.push({ sheet: nome.slice(0, 31), data: dados, stickyRowsCount: 1, columns: colunas.map(() => ({ width: 18 })) })
    resumo.push([{ value: nome }, { value: linhas.length, type: Number }])
  }
  const agora = new Date()
  const leiaMe = [
    [{ value: `Cópia de segurança FuelFlow — ${empresa || 'Estação de Serviço Quelimane'}`, fontWeight: 'bold' }],
    [{ value: `Feita em ${agora.toLocaleString('pt-PT')}` }],
    [],
    [{ value: 'Folha', fontWeight: 'bold' }, { value: 'Registos', fontWeight: 'bold' }],
    ...resumo,
  ]
  folhas.unshift({ sheet: 'Leia-me', data: leiaMe, columns: [{ width: 40 }, { width: 12 }] })
  onProgress?.(TABELAS.length, TABELAS.length, 'A criar o ficheiro')
  const carimbo = agora.toISOString().slice(0, 16).replace('T', '_').replace(':', 'h')
  await writeXlsxFile(folhas).toFile(`FuelFlow_copia_${carimbo}.xlsx`)
  try { localStorage.setItem(CHAVE, agora.toISOString()) } catch {}
  return resumo.reduce((a, r) => a + r[1].value, 0)
}
