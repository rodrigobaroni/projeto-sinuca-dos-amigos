// Tradução dos erros das RPCs (AUTH-01 passo 1b) para o toast.
//
// Duas camadas, de propósito:
//
// 1. Token exato: toda RPC levanta `raise exception '<token>'` (ver
//    schema.sql) e o PostgREST devolve esse token em error.message. O teste
//    rpcErrors.test.js cruza este dicionário com o schema nos dois sentidos -
//    token sem tradução e tradução sem token quebram o teste.
//
// 2. 23505 cru: unique_violation que escapou sem `exception when` próprio
//    (constraint nova, caminho ainda não coberto). O Postgres diz qual
//    constraint estourou na mensagem/detail; mapeamos pelo nome. Sem
//    constraint conhecida, uma frase genérica.
//
// Qualquer outro erro cai no fallback de sempre, `Erro: ${message}`.
export const RPC_ERROR_MESSAGES = {
  papel_insuficiente: "Sua conta não tem permissão para isso.",
  jogador_ja_existe: "Já existe um jogador com esse nome.",
  mesa_ja_existe: "Já existe uma mesa com esse nome.",
  jogador_indisponivel: "Esse jogador já foi escolhido por outra conta.",
  ja_vinculado: "Sua conta já está vinculada a um jogador.",
  jogador_inexistente: "Jogador não encontrado.",
  mesa_inexistente: "Mesa não encontrada.",
  mesa_ocupada: "Essa mesa já tem uma partida ao vivo.",
  partida_inexistente: "Partida não encontrada.",
  partida_nao_ao_vivo: "Essa partida não está mais ao vivo.",
  partida_nao_finalizada: "Só dá pra apagar partida finalizada. Cancele a partida ao vivo.",
  bola_invalida: "Bola inválida.",
  bola_ja_anotada: "Essa bola já foi anotada nesta partida.",
  bola_nao_encontrada: "Essa bola não está anotada nesta partida.",
  tipo_invalido: "Tipo de anotação inválido.",
  motivo_invalido: "Motivo da falta inválido.",
  jogador_fora_da_partida: "Esse jogador não está nesta partida.",
  nada_para_desfazer: "Não há jogada para desfazer.",
  nao_pode_alterar_proprio_papel: "Você não pode alterar o seu próprio papel.",
  ultimo_admin: "Não dá pra rebaixar o último admin.",
  nome_vazio: "Digite um nome.",
  dia_invalido: "Dia de jogatina inválido.",
  presenca_inexistente: "Esse jogador não está na folha de presença de hoje.",
  valor_invalido: "Valor inválido.",
  castigo_incompleto: "Informe a bola de castigo e quem derrubou.",
  lado_invalido: "Lado vencedor inválido.",
  papel_invalido: "Papel inválido.",
  perfil_inexistente: "Sua conta está sem perfil. Saia e entre de novo.",
  modo_invalido: "Modalidade inválida.",
  jogadores_invalidos: "Escolha jogadores diferentes para os dois lados.",
  dupla_invalida: "Dupla inválida: escolha 2 jogadores por lado.",
  quebra_invalida: "Quem quebra precisa estar na partida.",
};

export const CONSTRAINT_MESSAGES = {
  players_name_lower_idx: "Já existe um jogador com esse nome.",
  pool_tables_name_idx: "Já existe uma mesa com esse nome.",
  profiles_player_id_idx: "Esse jogador já foi escolhido por outra conta.",
  matches_table_live_idx: "Essa mesa já tem uma partida ao vivo.",
};

export const GENERIC_UNIQUE_MESSAGE = "Esse valor já está em uso.";

export function isRpcToken(error) {
  return Boolean(RPC_ERROR_MESSAGES[String(error?.message || "").trim()]);
}

export function friendlyError(error) {
  const message = String(error?.message ?? error ?? "").trim();
  if (RPC_ERROR_MESSAGES[message]) return RPC_ERROR_MESSAGES[message];
  if (error?.code === "23505") {
    const found = `${message} ${error.details || ""} ${error.hint || ""}`.match(/constraint "([^"]+)"/);
    return (found && CONSTRAINT_MESSAGES[found[1]]) || GENERIC_UNIQUE_MESSAGE;
  }
  return `Erro: ${message}`;
}
