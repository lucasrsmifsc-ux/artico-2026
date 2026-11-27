#!/usr/bin/env node
// Define a senha do app. Ela fica só em ../dados/.senha (fora do repositório,
// legível apenas pelo seu usuário) e nunca é mostrada, a não ser quando você
// pede para o script gerar uma.
import { writeFile, access, mkdir, chmod } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import readline from 'node:readline';
import { CONFIG } from '../app/config.js';
import * as C from '../app/js/crypto.js';
import { DADOS, ARQ_SENHA, ARQ_HASH } from './lib.mjs';

const PALAVRAS = `abacaxi abelha abraco acucar agulha alface algodao amarelo ameixa amigo ancora andar anel antena apito areia armario arroz arvore asa
avela aveia azeite azul bacia bala balde baleia banana banco bandeira barco batata bico bigode biscoito bola bolo bolsa bota
botao braco brasa brisa bruma bule buzina cabra cacau cadeira cafe caixa calca cama camelo caminho campo caneca caneta
canoa capa carta casaco castelo cavalo cebola cereja cesta chapeu chave chuva cidade cinza cobre coelho cofre colher colina copo
coral corda coruja cravo creme cubo dado dedal degrau dente doce dourado duna escada escova espelho esquilo estrada estrela faca
farol fada feira feno festa figo fita flauta floco flor fogao foguete folha fonte forno frasco fruta fumaca funil gaita
galho gato gaveta gelo girafa goiaba gorro grao grilo gruta harpa horta ilha janela jardim jarra jornal lago lanche lanterna
lapis laranja leite lenha leque lima limao linha lobo lona lua luva maca madeira mala manga manta mapa mar martelo
mel melao mesa milho moeda mola montanha morango muro navio neve ninho noz nuvem oculos onda orelha ouro ovelha padaria
palha panela pano papel parede pato pedra peixe pena pente pera pilha pimenta pinha pipa piscina placa pluma pomar ponte
porta prato praia prego queijo quadro rabo raiz ramo rede regua relogio remo rio roda rolha rosa sabao saco sal
sapato sela selo serra sino sofa sol sopa suco tabua taca tambor tapete teia telha tenda tigela tinta toalha tomate
torre touca trem trigo trilha tucano tulipa uva vaca vale vassoura vela vento verde vidro viola vulcao xale zebra`.split(/\s+/).filter(Boolean);
const LISTA = [...new Set(PALAVRAS)];

// Uma fila de linhas: funciona digitando no terminal ou recebendo texto por pipe.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
let mudo = false;
const escreverOriginal = rl._writeToOutput.bind(rl);
rl._writeToOutput = (texto) => { if (!mudo) escreverOriginal(texto); };
const linhas = [];
const esperando = [];
rl.on('line', (l) => { const w = esperando.shift(); if (w) w(l); else linhas.push(l); });
rl.on('close', () => { for (const w of esperando.splice(0)) w(''); });

function perguntar(texto, oculto) {
  process.stdout.write(texto);
  mudo = Boolean(oculto && process.stdin.isTTY);
  return new Promise((resolve) => {
    const pronto = (l) => {
      if (mudo) { mudo = false; process.stdout.write('\n'); }
      resolve(l);
    };
    if (linhas.length) pronto(linhas.shift()); else esperando.push(pronto);
  });
}

function sair(codigo) { rl.close(); process.exit(codigo); }

const trocar = process.argv.includes('--trocar');
let existe = true;
try { await access(ARQ_SENHA); } catch { existe = false; }
if (existe && !trocar) {
  console.log('Já existe uma senha definida. Os celulares instalados dependem dela.');
  console.log('Para trocar mesmo assim (todos terão de digitar a nova): node tools/definir-senha.mjs --trocar');
  sair(1);
}

console.log('Senha do app Ártico 2026');
console.log('Vocês dois vão digitá-la uma vez em cada celular. Maiúsculas e espaços extras não importam.');
console.log(`Sugestão: deixe em branco e eu gero 5 palavras simples, sem acento.\n`);

let senha = await perguntar('Digite a senha (não aparece na tela) ou só Enter para gerar: ', true);
if (!senha.trim()) {
  senha = Array.from({ length: 5 }, () => LISTA[randomInt(LISTA.length)]).join(' ');
  console.log('\nSenha gerada (anote agora num gerenciador de senhas; ela não será mostrada de novo):\n');
  console.log('    ' + senha + '\n');
  await perguntar('Aperte Enter depois de anotar. ', false);
} else {
  const norm = C.normalizePass(senha);
  if (norm.length < 12) { console.log('Curta demais: use pelo menos 12 caracteres (o ideal são 4 ou 5 palavras).'); sair(1); }
  const de_novo = await perguntar('Digite de novo para conferir: ', true);
  if (C.normalizePass(de_novo) !== norm) { console.log('As duas digitações não batem. Nada foi salvo.'); sair(1); }
  if (norm.split(' ').length < 4) console.log('Aviso: senhas com menos de 4 palavras são mais fáceis de adivinhar.');
}

const norm = C.normalizePass(senha);
await mkdir(DADOS, { recursive: true, mode: 0o700 });
await writeFile(ARQ_SENHA, norm + '\n', { mode: 0o600 });
await chmod(ARQ_SENHA, 0o600);
const { authToken } = await C.deriveKeys(norm, CONFIG.kdf.salt, CONFIG.kdf.iterations);
await writeFile(ARQ_HASH, (await C.tokenHashHex(authToken)) + '\n', { mode: 0o600 });
console.log('Pronto. A senha está salva em dados/.senha (só o seu usuário lê).');
console.log('Agora é só avisar o Claude: "senha definida".');
rl.close();
