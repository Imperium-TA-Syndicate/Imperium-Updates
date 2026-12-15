#!/usr/bin/env node
// Publica paquetes de actualización y sus firmas en este repositorio (lo usan los flujos de .github/workflows).
//
//   node herramientas/actualizaciones.js publicar <carpeta> --repo <dueño/repo> --rama-principal <main>
//     <carpeta>/paquete.json = { "producto", "etiqueta", "version", "archivo", "nombre"?, "notas"? } y el archivo del paquete.
//     Crea la versión <etiqueta><version> con el paquete y pedido-<etiqueta><version>.json (lo que se firma en la PC del editor).
//
//   node herramientas/actualizaciones.js firmas <carpeta> --repo <dueño/repo>
//     Sube cada <paquete>.firma.json de <carpeta> a la versión que tiene ese paquete, solo si la firma es buena con la clave
//     pública de abajo y lo firmado es exactamente el paquete publicado (mismo SHA-256).
//
// Los programas comprueban lo mismo antes de instalar: esto solo evita publicar una firma equivocada.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const CONTEXTO = 'IMPERIUM-ACTUALIZACION-1';
const CLAVES = ['TAXFIRMA1$oXoNL6UQpon4Lr9HWn1QP5yDBr6qYZy7TIOwvnBKppU'];
const MAX_PAQUETE = 95 * 1024 * 1024;   // GitHub no acepta archivos de más de 100 MB en el repositorio

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
function ghReal(args) { return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }); }
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function manifiestoTexto(m) { return JSON.stringify({ producto: str(m.producto), version: str(m.version), archivo: str(m.archivo), sha256: str(m.sha256).toLowerCase() }); }

function clavesPublicas(lista) {
  return (lista || CLAVES).map((k) => str(k)).filter((k) => /^TAXFIRMA1\$[A-Za-z0-9_-]{43}$/.test(k))
    .map((k) => crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: k.slice('TAXFIRMA1$'.length) }, format: 'jwk' }));
}

/** El texto de un .firma.json → manifiesto, solo si la firma es de una de las claves. */
function revisarFirma(texto, claves) {
  let caja;
  try { caja = JSON.parse(texto); } catch { throw new Error('no es JSON'); }
  if (!caja || typeof caja.manifiesto !== 'string' || typeof caja.firma !== 'string') throw new Error('le falta el manifiesto o la firma');
  const firma = Buffer.from(caja.firma, 'base64url');
  const datos = Buffer.from(CONTEXTO + '\n' + caja.manifiesto, 'utf8');
  if (!clavesPublicas(claves).some((k) => crypto.verify(null, datos, k, firma))) throw new Error('la firma no es de la clave del editor');
  const m = JSON.parse(caja.manifiesto);
  if (!/^[A-Z0-9-]{3,60}$/.test(str(m.producto)) || !/^\d+(\.\d+){1,3}$/.test(str(m.version)) || !/^[0-9a-f]{64}$/.test(str(m.sha256))) throw new Error('el manifiesto no tiene la forma esperada');
  return m;
}

function revisarPaquete(p, carpeta) {
  if (!p || typeof p !== 'object') throw new Error('paquete.json no es válido');
  if (!/^[A-Z0-9-]{3,60}$/.test(str(p.producto))) throw new Error('producto no válido: ' + str(p.producto));
  if (!/^[a-z0-9-]{2,40}-v$/.test(str(p.etiqueta))) throw new Error('etiqueta no válida (termina en -v): ' + str(p.etiqueta));
  if (!/^\d+(\.\d+){1,3}$/.test(str(p.version))) throw new Error('versión no válida: ' + str(p.version));
  const archivo = str(p.archivo);
  if (!/^[A-Za-z0-9._-]{3,120}$/.test(archivo) || archivo.includes('..') || !archivo.includes(str(p.version))) throw new Error('archivo no válido (debe llevar la versión en el nombre): ' + archivo);
  if (archivo.endsWith('.firma.json') || archivo.startsWith('pedido-')) throw new Error('archivo no válido: ' + archivo);
  const file = path.join(carpeta, archivo);
  if (!fs.existsSync(file)) throw new Error('falta el paquete ' + archivo + ' en la rama');
  const size = fs.statSync(file).size;
  if (!size || size > MAX_PAQUETE) throw new Error('el paquete pesa ' + size + ' bytes (máximo ' + MAX_PAQUETE + ')');
  return { ...p, archivo, file, tag: str(p.etiqueta) + str(p.version) };
}

/** o = { carpeta, repo, ramaPrincipal, gh, log, claves } → { tag, sha256, pedido } */
function publicar(o) {
  const gh = o.gh || ghReal, log = o.log || ((t) => console.log(t));
  const p = revisarPaquete(JSON.parse(fs.readFileSync(path.join(o.carpeta, 'paquete.json'), 'utf8')), o.carpeta);
  let existe = true;
  try { gh(['api', 'repos/' + o.repo + '/releases/tags/' + p.tag]); } catch { existe = false; }
  if (existe) throw new Error('ya existe la versión ' + p.tag + ' (no se reemplaza: publica otro número)');
  const sha = sha256(p.file);
  const pedido = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pedido-')), 'pedido-' + p.tag + '.json');
  fs.writeFileSync(pedido, JSON.stringify({ clave: (o.claves || CLAVES)[0], firmas: [{ producto: p.producto, version: p.version, archivo: p.archivo, sha256: sha }] }, null, 2) + '\n');
  const notas = path.join(path.dirname(pedido), 'notas.md');
  const extra = fs.existsSync(path.join(o.carpeta, 'notas.md')) ? fs.readFileSync(path.join(o.carpeta, 'notas.md'), 'utf8') : str(p.notas);
  fs.writeFileSync(notas, (extra || 'Versión ' + p.version + '.') + '\n\nSHA-256 de ' + p.archivo + ': `' + sha + '`\n');
  gh(['release', 'create', p.tag, p.file, pedido, '--repo', o.repo, '--title', str(p.nombre) || p.tag, '--notes-file', notas, '--target', o.ramaPrincipal || 'main']);
  log('Publicada ' + p.tag + ' con ' + p.archivo + ' (SHA-256 ' + sha + ') y ' + path.basename(pedido) + '. Falta la firma: firma el pedido en tu PC.');
  return { tag: p.tag, sha256: sha, pedido: path.basename(pedido) };
}

/** o = { carpeta, repo, gh, log, claves } → nombres subidos */
function subirFirmas(o) {
  const gh = o.gh || ghReal, log = o.log || ((t) => console.log(t));
  const nombres = fs.readdirSync(o.carpeta).filter((n) => n.endsWith('.firma.json')).sort();
  if (!nombres.length) throw new Error('no hay ningún .firma.json en la rama');
  const versiones = JSON.parse(gh(['api', 'repos/' + o.repo + '/releases?per_page=100']));
  const subidas = [];
  for (const nombre of nombres) {
    const archivo = nombre.slice(0, -'.firma.json'.length);
    const rel = versiones.find((r) => (r.assets || []).some((a) => a.name === archivo));
    if (!rel) throw new Error(nombre + ': ninguna versión publicada tiene el paquete ' + archivo);
    let m;
    try { m = revisarFirma(fs.readFileSync(path.join(o.carpeta, nombre), 'utf8'), o.claves); } catch (e) { throw new Error(nombre + ': ' + e.message + '. No se sube.'); }
    if (m.archivo !== archivo) throw new Error(nombre + ': firma el paquete ' + m.archivo + ', no ' + archivo + '. No se sube.');
    if (!str(rel.tag_name).endsWith('-v' + m.version)) throw new Error(nombre + ': firma la versión ' + m.version + ', pero el paquete está en ' + rel.tag_name + '. No se sube.');
    const a = rel.assets.find((x) => x.name === archivo);
    let sha = /^sha256:[0-9a-f]{64}$/i.test(str(a.digest)) ? str(a.digest).slice(7).toLowerCase() : '';
    if (!sha) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paquete-'));
      gh(['release', 'download', rel.tag_name, '--repo', o.repo, '--pattern', archivo, '--dir', dir, '--clobber']);
      sha = sha256(path.join(dir, archivo));
    }
    if (sha !== m.sha256) throw new Error(nombre + ': lo firmado no es el paquete publicado (SHA-256 distinto). No se sube.');
    gh(['release', 'upload', rel.tag_name, path.join(o.carpeta, nombre), '--repo', o.repo, '--clobber']);
    log('Firma subida: ' + nombre + ' → ' + rel.tag_name);
    subidas.push(nombre);
  }
  return subidas;
}

if (require.main === module) {
  const [orden, carpeta, ...rest] = process.argv.slice(2);
  const opt = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : ''; };
  try {
    if (orden === 'publicar') publicar({ carpeta, repo: opt('--repo'), ramaPrincipal: opt('--rama-principal') });
    else if (orden === 'firmas') subirFirmas({ carpeta, repo: opt('--repo') });
    else throw new Error('Uso: actualizaciones.js publicar|firmas <carpeta> --repo <dueño/repo>');
  } catch (e) { console.error('::error::' + (e && e.message || e)); process.exitCode = 1; }
}
module.exports = { CONTEXTO, CLAVES, manifiestoTexto, revisarFirma, revisarPaquete, publicar, subirFirmas };
