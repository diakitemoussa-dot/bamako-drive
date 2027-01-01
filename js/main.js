import { OnFoot } from './onfoot.js';
import { CarReflections } from './reflections.js';
import * as THREE from 'three';
import { World, shared } from './world.js';
import { RoadField } from './road_field.js';
import { Atmosphere, PRESETS } from './sky.js';
import { Models, KINDS, NAMES, PHYS } from './vehicles.js';
import { Garage } from './garage.js';
import { setupHeroCreator, heroSeen, markHeroSeen } from './hero_creator.js';
import { startPlayers } from './players.js';
import { Player } from './player.js';
import { Input, readPad } from './input.js';
import { Graph } from './graph.js';
import { PROFILES, detect, DynRes } from './quality.js';
import { Sound } from './audio.js';
import { Radio } from './radio.js';
import { Bats } from './bats.js';
import { Missions } from './missions/engine.js';
import { Signal } from './signal.js';
import { Cockpit, cockpitEye } from './cockpit.js';   // vue cabine (touche C) : tableau de bord, volant et mains qui tournent, compteur...
import { addLandmarks } from './landmarks.js';
import { Police } from './police.js';
import { CityAmbience } from './ambience.js';
import { PnjSons } from './pnj_sons.js';   // un son propre à chaque véhicule et à chaque personne proche (moteur, klaxon, voix)
import { stopSpeech, pauseSpeech } from './missions/voice.js';
import { initFeedback, openFeedback, missionDone, mountMenuCard, sessionEnded } from './feedback.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hasAR, openAR, closeAR, arOpen } from './ar.js';
import { trText, getLang, setLang } from './missions/bambara.js';
import { loadVoices, getVolume, setVolume } from './voixbm.js';
import { sweepDepth, trimUploads } from './shadow_perf.js';   // matériaux de profondeur par famille d'objets (moins de CPU dans la passe d'ombres)
import { WrongWay } from './wrongway.js';   // avertissement « Sens interdit » (contresens d'une rue à sens unique / d'un rond-point)
import { FLAT, flatRenderer, flatFrame } from './style_flat.js';   // style flat (js/style_flat.js) : ?style=flat pour l'activer ; par défaut le rendu reste le cartoon (= ?style=classic)
import { Meteo } from './meteo.js';
import { Decouverte } from './decouverte.js';
import { Cinematique } from './cinematique.js';   // tour de caméra autour d'un monument découvert (jeu en pause, ville animée)   // Carnet de Bamako : découverte libre des monuments (data/monuments.json)   // météo : nuages, pluie, vent, poussière, brouillard, orage (js/meteo.js) ; « dégagé » par défaut = rendu inchangé

const $ = id => document.getElementById(id);
const wrongWay = new WrongWay();
const PLACES = [
  { name: 'Monument de la Paix', x: -843.6, z: 853.8 }, { name: 'Grand Marché', x: 656, z: -586 }, { name: 'Monument de l\'Indépendance', x: -183, z: 212 }, { name: 'Ecobank (Ave de la Nation)', x: -251, z: 337 },
  { name: 'Tour BCEAO', x: 510, z: 705 }, { name: 'Cathédrale', x: 377, z: -520 }, { name: 'Grande Mosquée', x: 1058, z: -880 }, { name: 'Stade Modibo Keïta', x: 1059, z: -2342 }];
const LANDMARKS = [...PLACES, { name: 'Palais de la Culture', x: 1315, z: 1636 }, { name: 'Azalaï Hôtel', x: -523, z: 1091 }, { name: 'Radisson Collection', x: -1263, z: 1077 }, { name: 'Cité Administrative', x: -768, z: 1170 }, { name: 'Hôtel de l\'Amitié', x: 1034, z: 86 }, { name: 'Hôtel Libya', x: 1060, z: 511 }, { name: 'Gare de Bamako', x: 437, z: -1040 }, { name: 'CHU Gabriel Touré', x: 660, z: -1353 }, { name: 'Musée National', x: 378, z: -2172 }, { name: 'Assemblée Nationale', x: 1016, z: -1046 }, { name: 'Mémorial Modibo Keïta', x: -662, z: 911 }, { name: 'CICB', x: -300, z: 984 }];
// lieux célèbres : les murs autour (220 m) gardent leurs couleurs et fenêtres d'origine (sauf les quartiers de marché, voulus à la bamakoise)
{ const busy = new Set(['Grand Marché', 'Grande Mosquée', 'Cathédrale', 'Gare de Bamako', 'CHU Gabriel Touré']); let k = 0;
  for (const l of LANDMARKS) { if (busy.has(l.name) || k >= shared.uKeep.value.length) continue; shared.uKeep.value[k++].set(l.x, l.z, 220); } }
const sel = { car: 'taxi', ci: 0, place: 0, time: 'reel', traffic: 0.7, quality: 'auto' };
let heroUI = null, garage = null, decouverte = null, cine = null, cineBack = null;
const state = { running: false, paused: false, cam: 0, lights: null, hornT: 0, score: 100, toast: 0, ready: false, flying: false };

// ---------------- renderer / scene ----------------
let prof = PROFILES[detect()]; const urlQ = new URLSearchParams(location.search).get('q'); if (urlQ && PROFILES[urlQ]) prof = PROFILES[urlQ];
let meteo = null, foot = null, roadGen = null, toon = null, renderer, scene, camera, world, atmo, models, graph, player, input, sound, dyn, traffic = null, reflections = null, facades = null, streetProps = null, solarLamps = null, bornes = null, parking = null, hawkers = null, bats = null, missions = null, signal = null, police = null, ambience = null, pnjSons = null, roadField = null;
function createRenderer() {
  if (renderer) renderer.dispose();
  renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: prof.antialias, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, prof.pixelRatio)); renderer.setSize(innerWidth, innerHeight, false); renderer.localClippingEnabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = prof.shadows; renderer.shadowMap.type = prof === PROFILES.low ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  flatRenderer(renderer);
  { const tq = new URLSearchParams(location.search).get('toon'); toon = null; if ((tq !== '0' && !FLAT) || tq === '1') import('./toon.js').then(m => { toon = new m.Toon(renderer, prof.antialias ? 4 : 0); }).catch(e => console.warn('toon indisponible', e)); }   // style dessin animé
}
function setupScene() {
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(64, innerWidth/innerHeight, 0.4, 6000); scene.add(camera);
  if (!reflections) reflections = new CarReflections(renderer, scene, prof); else reflections.rebind(scene);   // reflets des voitures (js/reflections.js)
  world = new World(scene, prof); { const w0 = world, s0 = scene, p0 = prof; import('./stations.js').then(m => { w0.stations = new m.Stations(w0, s0, p0); }).catch(e => console.warn('stations-service indisponibles', e)); } addLandmarks(scene, prof); atmo = new Atmosphere(scene, renderer, prof); dyn = new DynRes(renderer, prof.pixelRatio);
  if (meteo) meteo.dispose(); meteo = new Meteo({ scene, camera, renderer, atmo, prof, getWorld: () => world, getSound: () => sound, getPlayer: () => (state.running ? player : null), getTraffic: () => traffic, getHawkers: () => hawkers, live: () => state.running && !state.paused && !EX.on }); atmo.meteo = meteo;
}
addEventListener('resize', () => { if (!renderer) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); checkOrientation(); });
function checkOrientation() { const portrait = innerHeight > innerWidth*1.05 && input && input.isTouch; $('rotate').classList.toggle('hidden', !portrait); }

// ---------------- toasts / score ----------------
function toast(msg, kind = '', t = 2.2) { const el = $('toast'); el.textContent = trText(msg); el.className = 'show ' + kind; state.toast = t; }
function penalty(n, why) { state.score = Math.max(0, state.score - n); $('scoreVal').textContent = Math.round(state.score); toast('⚠ ' + why + '  -' + n, 'bad'); }

// ---------------- night lights: street lamps (pools + glow), player headlights ----------------
/** puissance des phares du joueur, en part de l'ancienne (1 = avant) : vue extérieure / vue cabine. Baisser pour des phares plus doux. */
const HL_EXT = 0.5, HL_CABINE = 0.22;
let hlDose = HL_EXT, lampPool = null, lampGlow = null, headSpots = [], cones = null, lampSpots = [], lampSrc = new Float32Array(0), lampSelT = 0;
function glowTexture() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 2, 64, 64, 62); r.addColorStop(0, 'rgba(255,252,240,1)'); r.addColorStop(0.25, 'rgba(255,246,228,.6)'); r.addColorStop(1, 'rgba(255,240,220,0)'); /* lampadaires blancs (LED) */ g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }
function setupLights() {
  const tex = glowTexture(); const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI/2);
  lampPool = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: tex, color: 0xffe0a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }), 2500); lampPool.frustumCulled = false; lampPool.count = 0; scene.add(lampPool);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2500*3), 3));
  lampGlow = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, size: 8.5, sizeAttenuation: true, color: 0xffe3a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 })); lampGlow.frustumCulled = false; scene.add(lampGlow);
  world.onTilesChanged = refreshLamps;
  // lampadaires : projecteurs blancs dirigés vers le sol sur les N lampadaires les plus proches du joueur (ils éclairent la route, les voitures, les objets) ; nombre fixe (pas de recompilation des matériaux)
  lampSpots = []; for (let i = 0; i < (prof.shadows ? 10 : 6); i++) { const s = new THREE.SpotLight(0xffe0a0, 0, 40, 1.0, 0.9, 1.5); s.castShadow = false; s.position.set(0, -500, 0); s.target.position.set(0, -510, 0); scene.add(s); scene.add(s.target); lampSpots.push(s); }
  for (let i = 0; i < 2; i++) { const s = new THREE.SpotLight(0xffd68a, 0, 95, 0.52, 0.55, 1.2); s.castShadow = false; scene.add(s); scene.add(s.target); headSpots.push(s); }
}
const _l = [];
function refreshLamps() {
  if (!lampPool) return; world.allLamps(_l);
  if (solarLamps) { let j = 0; for (let i = 0; i < _l.length; i += 3) { if (solarLamps.nearPole(_l[i], _l[i + 2], 5)) continue; _l[j++] = _l[i]; _l[j++] = _l[i + 1]; _l[j++] = _l[i + 2]; } _l.length = j; const g = solarLamps.glow; for (let i = 0; i < g.length; i++) _l.push(g[i]); }   // halos : ceux des anciens luminaires non remplacés + ceux des ampoules des lampadaires solaires
  lampSrc = Float32Array.from(_l); lampSelT = 0;   // sources de lumière (x, y, z) pour les projecteurs
  const n = Math.min(_l.length/3, 2500), M = new THREE.Matrix4(), pos = lampGlow.geometry.attributes.position.array;
  for (let i = 0; i < n; i++) { const x = _l[i*3], y = _l[i*3 + 1], z = _l[i*3 + 2]; const g = world.ground(x, z, y - 5) ?? (y - 6); M.makeScale(15, 1, 15); M.setPosition(x, g + 0.09, z); lampPool.setMatrixAt(i, M); pos[i*3] = x; pos[i*3 + 1] = y; pos[i*3 + 2] = z; }
  lampPool.count = n; lampPool.instanceMatrix.needsUpdate = true; lampGlow.geometry.attributes.position.needsUpdate = true; lampGlow.geometry.setDrawRange(0, n);
}
// red warning lights (data/beacons.json): glow + a very faint red light, evening and night
let beaconGlow = null, beaconLight = null;
async function setupBeacons() {
  const list = await fetch('data/beacons.json').then(r => r.ok ? r.json() : []).catch(() => []); if (!list.length) return;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 31); r.addColorStop(0, 'rgba(255,90,70,1)'); r.addColorStop(0.3, 'rgba(255,30,20,.6)'); r.addColorStop(1, 'rgba(255,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list.flatMap(b => [b[0], b[1], b[2]])), 3));
  beaconGlow = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 16, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 })); beaconGlow.frustumCulled = false; scene.add(beaconGlow);
  const c = list.reduce((a, b) => [a[0] + b[0]/list.length, a[1] + b[1]/list.length, a[2] + b[2]/list.length], [0, 0, 0]);
  beaconLight = new THREE.PointLight(0xff2a18, 0, 70, 2); beaconLight.position.set(c[0], c[1] + 2, c[2]); scene.add(beaconLight);
}
function updateBeacons(now) { if (!beaconGlow) return; const k = atmo.dusk || 0, p = 0.8 + 0.5*Math.sin(now/1000*2.4); beaconGlow.visible = k > 0.01; beaconGlow.material.opacity = Math.min(1, k*p); beaconLight.intensity = 120*k*p; }
const lightK = () => Math.max(atmo.night, (atmo.dusk || 0)*0.9);   // lumières (phares, feux, lampadaires) : allumées dès que le soleil est bas, pas seulement en pleine nuit
let plRear = null;
function setupPlayerRear() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 31); r.addColorStop(0, 'rgba(255,130,110,1)'); r.addColorStop(0.3, 'rgba(255,40,30,.75)'); r.addColorStop(1, 'rgba(255,20,10,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)); plRear = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), size: 2.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); plRear.frustumCulled = false; scene.add(plRear); }
function updateNightLights(dt) {
  const k = lightK(); if (solarLamps) solarLamps.setNight(k); lampPool.material.opacity = 0.34*k;
  lampSelT -= dt; if (lampSpots.length && lampSelT <= 0) {   // choix des lampadaires les plus proches du joueur (toutes les 0,25 s)
    lampSelT = 0.25; const N = lampSpots.length, bd = new Float32Array(N).fill(1e12), bi = new Int32Array(N).fill(-1);
    for (let i = 0; i < lampSrc.length; i += 3) { const dx = lampSrc[i] - player.x, dz = lampSrc[i + 2] - player.z, d = dx*dx + dz*dz; if (d > 3600) continue; let w = -1, wd = d; for (let j = 0; j < N; j++) if (bd[j] > wd) { w = j; wd = bd[j]; } if (w >= 0) { bd[w] = d; bi[w] = i; } }
    lampSpots.forEach((s, j) => { const i = bi[j]; if (i < 0) { s.userData.on = false; return; } s.userData.on = true; s.position.set(lampSrc[i], lampSrc[i + 1] - 0.15, lampSrc[i + 2]); s.target.position.set(lampSrc[i], lampSrc[i + 1] - 9, lampSrc[i + 2]); s.target.updateMatrixWorld(); }); }
  for (const s of lampSpots) s.intensity = s.userData.on ? 240*k : 0; lampGlow.material.opacity = 0.55*k; lampPool.visible = lampGlow.visible = k > 0.02;
  const on = state.lights === null ? k > 0.35 : state.lights; player.car.front.material.color.setScalar(on ? 1.6 : 0.85);
  const f = [Math.cos(player.yaw), Math.sin(player.yaw)], r = [-f[1], f[0]];
  hlDose += ((state.cam === 1 ? HL_CABINE : HL_EXT) - hlDose)*Math.min(1, dt*4);   // dosage des phares du joueur : plus doux en vue cabine (le sol devant le capot était blanc), transition progressive
  headSpots.forEach((s, i) => { const side = i ? 0.55 : -0.55; s.intensity = on ? 620*hlDose*Math.max(k, 0.25)*(prof.shadows ? 1.2 : 1) : 0; s.position.set(player.x + f[0]*player.len*0.45 + r[0]*side, player.y + 0.75, player.z + f[1]*player.len*0.45 + r[1]*side); s.target.position.set(player.x + f[0]*28 + r[0]*side*1.5, player.y - 0.2, player.z + f[1]*28 + r[1]*side*1.5); });
  if (!plRear || plRear.parent !== scene) { if (plRear && plRear.parent) plRear.parent.remove(plRear); plRear = null; setupPlayerRear(); }
  { const hw = player.car.kind === 'moto' ? 0 : 0.6, fx = f[0]*(player.len*0.5 + 0.1), fz = f[1]*(player.len*0.5 + 0.1), p = plRear.geometry.attributes.position.array, y = player.y + (player.car.kind === 'truck' || player.car.kind === 'sotrama' ? 0.95 : 0.75);
    p[0] = player.x - fx - r[0]*hw; p[1] = y; p[2] = player.z - fz - r[1]*hw; p[3] = player.x - fx + r[0]*hw; p[4] = y; p[5] = player.z - fz + r[1]*hw; plRear.geometry.setDrawRange(0, hw ? 2 : 1); plRear.geometry.attributes.position.needsUpdate = true;
    const strong = !!player.braking || Math.abs(player.speed) < 0.6; plRear.material.opacity = Math.min(1, k*0.5 + (strong ? 0.5 : 0)); plRear.material.size = strong ? 2.7 : 1.6; plRear.visible = k > 0.03; }
  if (traffic) { traffic.beamWx = 1 + 0.5*Math.min(1, meteo && meteo.cur ? meteo.cur.rain || 0 : 0); traffic.setNight(k); }   // faisceaux des PNJ un peu plus visibles sous la pluie
}
// ---------------- camera ----------------
let cockpit = null, curInp = null;   // cockpit : intérieur de la voiture du joueur (js/cockpit.js) ; curInp : dernières entrées lues
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), _eyeW = new THREE.Vector3(), _qB = new THREE.Quaternion(), _qY = new THREE.Quaternion(), _qD = new THREE.Quaternion(), _qI = new THREE.Quaternion(), _AY = new THREE.Vector3(0, 1, 0); let camYaw = 0, shake = 0, fovCur = 64, lookYaw = 0, lookPitch = 0, lookIdle = 0;
function updateCamera(dt) {
  if (foot && foot.on) { foot.camera(dt, camera); camPos.copy(camera.position); player.car.parts.visible = true; if (cockpit) cockpit.update(dt, { on: false }); if (camera.near !== 0.4) { camera.near = 0.4; camera.updateProjectionMatrix(); } return; }
  const p = player, speed = p.speed, back = [Math.cos(p.yaw), Math.sin(p.yaw)];
  camYaw += ((Math.hypot(p.vx, p.vz) > 4 && p.vf > 0 ? Math.atan2(p.vz*0.35 + back[1]*0.65*Math.hypot(p.vx, p.vz), p.vx*0.35 + back[0]*0.65*Math.hypot(p.vx, p.vz)) : p.yaw) - camYaw + Math.PI*3) % (Math.PI*2) - Math.PI;
  const cy = p.yaw + 0; const mode = state.cam; let tx, ty, tz, lx, ly, lz;
  const fx = Math.cos(cy), fz = Math.sin(cy), tall = p.kind === 'truck' ? 1.5 : p.kind === 'sotrama' ? 0.8 : 0;
  if (mode === 0) { const d = 7.2 + speed*0.035 + p.len*0.25, h = 2.7 + tall + speed*0.006; tx = p.x - fx*d; tz = p.z - fz*d; ty = p.y + h; lx = p.x + fx*6; lz = p.z + fz*6; ly = p.y + 1.1; }
  else if (mode === 1) { const E = cockpit && cockpit.ok ? cockpit.eye : null, hx = E ? E[0] : p.K.cam ? p.K.cam[0] : p.kind === 'moto' ? -0.2 : 0.35, hy = E ? E[1] : p.K.cam ? p.K.cam[1] : p.kind === 'truck' ? 2.55 : p.kind === 'sotrama' ? 1.9 : p.kind === 'moto' ? 1.5 : p.kind === 'suv' || p.kind === 'pickup' ? 1.55 : 1.22, hz = E ? E[2] : 0;   // yeux du conducteur (cockpit) : à sa place dans l'habitacle, pas au centre
    tx = p.x + fx*hx - fz*hz; tz = p.z + fz*hx + fx*hz; ty = p.y + hy;
    if (E && p.car.parts) { p.car.root.updateMatrixWorld(true); _eyeW.set(hx, hy, hz).applyMatrix4(p.car.parts.matrixWorld); tx = _eyeW.x; ty = _eyeW.y; tz = _eyeW.z; }   // la tête suit la caisse (plongée au freinage, roulis en virage) : capot, tableau de bord et rétros bougent d'un seul bloc
    lx = tx + fx*30; lz = tz + fz*30; ly = ty - 30*Math.tan(E ? cockpit.pitch : 0.0033); }
  else { const d = 14 + speed*0.08; tx = p.x - fx*d; tz = p.z - fz*d; ty = p.y + 8 + speed*0.03; lx = p.x + fx*4; lz = p.z + fz*4; ly = p.y + 0.5; }
  { const L = input.look; if (L.on) { lookYaw += L.x*dt*2.4; lookPitch = Math.max(-0.12, Math.min(1.05, lookPitch + L.y*dt*1.2)); lookIdle = 0; } else { lookIdle += dt; if (lookIdle > 1.4) { const r = 1 - Math.exp(-dt*3); lookYaw -= Math.atan2(Math.sin(lookYaw), Math.cos(lookYaw))*r; lookPitch -= lookPitch*r; if (Math.abs(lookYaw) < 0.004 && Math.abs(lookPitch) < 0.004) lookYaw = lookPitch = 0; } }
    if (lookYaw || lookPitch) { const c = Math.cos(lookYaw), sn = Math.sin(lookYaw);
      if (mode === 1) { const dx = lx - tx, dz = lz - tz; lx = tx + dx*c - dz*sn; lz = tz + dx*sn + dz*c; ly += Math.tan(lookPitch)*30; }
      else { const dx = tx - p.x, dz = tz - p.z; tx = p.x + dx*c - dz*sn; tz = p.z + dx*sn + dz*c; ty += Math.sin(lookPitch)*Math.hypot(dx, dz)*1.1; lx = p.x; lz = p.z; ly = p.y + 1.2; } } }
  const k = mode === 1 ? 1 : 1 - Math.exp(-dt*(mode === 0 ? 5.5 : 4)); camPos.x += (tx - camPos.x)*k; camPos.y += (ty - camPos.y)*k; camPos.z += (tz - camPos.z)*k; camLook.x += (lx - camLook.x)*(mode === 1 ? 1 : k*1.4); camLook.y += (ly - camLook.y)*(mode === 1 ? 1 : k*1.4); camLook.z += (lz - camLook.z)*(mode === 1 ? 1 : k*1.4);
  const g = world.ground(camPos.x, camPos.z, p.y); if (g !== null && camPos.y < g + 0.7) camPos.y = g + 0.7;
  if (shake > 0) { shake -= dt; camera.position.set(camPos.x + (Math.random() - 0.5)*shake*0.6, camPos.y + (Math.random() - 0.5)*shake*0.4, camPos.z + (Math.random() - 0.5)*shake*0.6); } else camera.position.copy(camPos);
  camera.lookAt(camLook); const cp = mode === 1 && !!cockpit && cockpit.ok; if (cp && p.kind === 'moto') camera.rotateZ(-p.lean*0.6);   // moto : la caméra penche un peu avec la moto
  if (cp && p.kind !== 'moto' && p.car.parts) { p.car.parts.getWorldQuaternion(_qB); _qY.setFromAxisAngle(_AY, -p.yaw); _qD.copy(_qY).invert().multiply(_qB); _qI.identity().slerp(_qD, 0.45); camera.quaternion.premultiply(_qB.copy(_qY).multiply(_qI).multiply(_qD.copy(_qY).invert())); }   // la caméra suit à moitié l'inclinaison de la caisse (le reste se voit comme un balancement de l'habitacle)
  const fov = cp ? cockpit.fov + Math.min(speed, 55)*0.12 : 62 + Math.min(speed, 55)*0.38 + (mode === 1 ? 6 : 0), nr = cp ? 0.15 : 0.4; fovCur += (fov - fovCur)*Math.min(1, dt*3); if (Math.abs(camera.fov - fovCur) > 0.05 || camera.near !== nr) { camera.fov = fovCur; camera.near = nr; camera.updateProjectionMatrix(); }   // cabine : champ stable, plan proche rapproché (volant et mains à ~50 cm)
  if (cockpit) cockpit.update(dt, { on: cp, camera, rain: meteo && meteo.cur ? meteo.cur.rain : 0, night: lightK(), inp: curInp, signal, lights: state.lights === null ? lightK() > 0.35 : state.lights });
  player.car.parts.visible = !(mode === 1 && p.kind !== 'moto' && false);
}

// ---------------- HUD ----------------
let mapCtx = null, hudT = 0, limitT = 0, curLimit = null, whereT = 0;
function updateHud(dt) {
  const kmh = Math.round(player.speed*3.6); $('speedVal').textContent = kmh; $('rpmFill').style.width = Math.round(player.rpm*100) + '%'; $('gear').textContent = player.vf < -0.5 ? 'R' : kmh < 2 ? 'N' : player.gear;
  $('clockTime').textContent = atmo.label(); $('clockPeriod').textContent = atmo.period() + (atmo.auto ? ' · cycle' : '');
  limitT -= dt; if (limitT <= 0) { limitT = 0.3; const n = graph.nearest(player.x, player.z, 9, e => e.rank >= 1 && e.level === (world.hasDeck(player.x, player.z) && player.y > (world.ground(player.x, player.z, -1e3) ?? 0) + 3 ? 1 : 0)); player.onRoad = !!n; curLimit = n ? n.edge.limit : null; $('limit').classList.toggle('hidden', curLimit === null); if (curLimit !== null) $('limitVal').textContent = curLimit; }
  const over = curLimit !== null && kmh > curLimit + 14; $('speedVal').style.color = over ? '#F9D58B' : ''; if (over && player.speed > 3) { state.over = (state.over || 0) + dt; if (state.over > 4) { penalty(2, 'Excès de vitesse'); state.over = 0; } } else state.over = 0;
  // sens interdit : contresens d'une rue à sens unique ou mauvais sens d'un rond-point (circulation à droite) -> badge « Sens interdit » (js/wrongway.js, FR / bambara) puis -3 points si on persiste ; ne bloque jamais le joueur
  if (wrongWay.update(dt, player, graph, world, !(foot && foot.on)) === 'penalite') penalty(3, 'Sens interdit !');
  whereT -= dt; if (whereT <= 0) { whereT = 1; let b = null, bd = 450*450; for (const l of LANDMARKS) { const d = (l.x - player.x)**2 + (l.z - player.z)**2; if (d < bd) { bd = d; b = l; } } $('where').textContent = b ? 'Près de : ' + b.name : 'Bamako'; }
  if (state.toast > 0) { state.toast -= dt; if (state.toast <= 0) $('toast').className = ''; }
  drawMap();
}
function drawMap() {
  const c = $('minimap'); if (!mapCtx) mapCtx = c.getContext('2d'); const g = mapCtx, W = c.width, [x0, z0, sc] = graph.mapOrg, R = 360/2; g.save(); g.clearRect(0, 0, W, W); g.beginPath(); g.arc(R, R, R, 0, Math.PI*2); g.clip(); g.fillStyle = '#3b2c42'; g.fillRect(0, 0, W, W);
  const zoom = 1.4/ (1 + Math.min(player.speed, 40)*0.01); g.translate(R, R*1.25); g.rotate(-player.yaw - Math.PI/2); g.scale(zoom, zoom); g.drawImage(graph.mapCanvas, -(player.x - x0)/sc, -(player.z - z0)/sc);
  if (traffic) { g.fillStyle = 'rgba(248,243,234,.85)'; for (const p of traffic.nearPositions(260)) g.fillRect((p[0] - player.x)/sc - 1, (p[1] - player.z)/sc - 1, 2.2, 2.2); }
  if (missions) missions.drawMini(g, sc);
  if (decouverte) decouverte.drawMini(g, sc, player.x, player.z, player.yaw);
  g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.moveTo(R, R*1.25 - 13); g.lineTo(R + 9, R*1.25 + 10); g.lineTo(R, R*1.25 + 5); g.lineTo(R - 9, R*1.25 + 10); g.closePath(); g.fillStyle = '#F9D58B'; g.fill(); g.strokeStyle = '#55415D'; g.lineWidth = 3; g.stroke(); g.restore();
}


// ---------------- big map (tap the mini-map) ----------------
const BM = { open: false, cx: 0, cz: 0, z: 0.12, minZ: 0.05, maxZ: 0.9, ptr: new Map(), pinch: 0, wasPaused: false, dirty: true };
function bigMapFit() { const cv = $('bigmapCv'); BM.minZ = Math.min(innerWidth/5000, innerHeight/5700)*0.9; BM.maxZ = 1.0; }
function openMap() { if (!state.running || BM.open) return; BM.open = true; BM.wasPaused = state.paused; state.paused = true; if (foot) foot.suspend(true); sound.horn(false); $('bigmap').classList.remove('hidden'); bigMapFit(); BM.cx = player.x; BM.cz = player.z; BM.z = Math.max(BM.minZ, Math.min(0.22, BM.maxZ)); sizeBigMap(); BM.dirty = true; }
function closeMap() { if (!BM.open) return; BM.open = false; $('bigmap').classList.add('hidden'); if (!BM.wasPaused) { state.paused = false; if (foot) foot.suspend(false); input.takeEdges(); } }
function sizeBigMap() { const cv = $('bigmapCv'), dpr = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(innerWidth*dpr); cv.height = Math.round(innerHeight*dpr); BM.dpr = dpr; BM.dirty = true; }
function zoomMap(f, px, pz) { const nz = Math.max(BM.minZ, Math.min(BM.maxZ, BM.z*f)); if (px !== undefined) { const wx = BM.cx + (px - innerWidth/2)/BM.z, wz = BM.cz + (pz - innerHeight/2)/BM.z; BM.z = nz; BM.cx = wx - (px - innerWidth/2)/BM.z; BM.cz = wz - (pz - innerHeight/2)/BM.z; } else BM.z = nz; BM.dirty = true; }
function setupBigMap() {
  if (input.isTouch) $('bmHint').textContent = 'Glisse pour déplacer · pince pour zoomer · ✕ pour fermer';
  $('minimap').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); openMap(); });
  $('bmClose').onclick = closeMap; $('bmIn').onclick = () => zoomMap(1.5); $('bmOut').onclick = () => zoomMap(1/1.5); $('bmCenter').onclick = () => { BM.cx = player.x; BM.cz = player.z; BM.dirty = true; };
  const cv = $('bigmapCv');
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); BM.ptr.set(e.pointerId, [e.clientX, e.clientY]); BM.pinch = 0; cv.style.cursor = 'grabbing'; });
  cv.addEventListener('pointermove', e => { const p = BM.ptr.get(e.pointerId); if (!p) return; const pts = [...BM.ptr.values()];
    if (BM.ptr.size === 1) { BM.cx -= (e.clientX - p[0])/BM.z; BM.cz -= (e.clientY - p[1])/BM.z; }
    else if (BM.ptr.size === 2) { const other = [...BM.ptr.entries()].find(([id]) => id !== e.pointerId)[1], d = Math.hypot(e.clientX - other[0], e.clientY - other[1]); if (BM.pinch) zoomMap(d/BM.pinch, (e.clientX + other[0])/2, (e.clientY + other[1])/2); BM.pinch = d; }
    p[0] = e.clientX; p[1] = e.clientY; BM.dirty = true; });
  const up = e => { BM.ptr.delete(e.pointerId); BM.pinch = 0; cv.style.cursor = 'grab'; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomMap(e.deltaY < 0 ? 1.2 : 1/1.2, e.clientX, e.clientY); }, { passive: false });
  addEventListener('keydown', e => { if (EX.on && e.code === 'Escape') { if (arOpen()) closeAR(); else stopExplore(); return; } if (state.running && !e.repeat && e.code === 'KeyN' && radio.on) radio.next(); if (!state.running || e.repeat) return; if (e.code === 'KeyF' && !/^(INPUT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) { openFeedback({ trigger: 'touche F' }); return; } if (e.code === 'KeyM') { BM.open ? closeMap() : openMap(); } else if (e.code === 'Escape' || e.code === 'KeyP') { if (BM.open) closeMap(); else pause(!state.paused); } });
  addEventListener('resize', () => { if (BM.open) sizeBigMap(); });
}
function drawBigMap() {
  const cv = $('bigmapCv'), g = cv.getContext('2d'), d = BM.dpr || 1, W = cv.width, H = cv.height, z = BM.z*d; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#3b2c42'; g.fillRect(0, 0, W, H);
  const [x0, z0, sc] = graph.mapOrg; g.imageSmoothingEnabled = true; g.save(); g.translate(W/2 + (x0 - BM.cx)*z, H/2 + (z0 - BM.cz)*z); g.scale(sc*z, sc*z); g.drawImage(graph.mapCanvas, 0, 0); g.restore();
  const S = (x, zz) => [W/2 + (x - BM.cx)*z, H/2 + (zz - BM.cz)*z];
  // landmarks
  g.font = `600 ${Math.round(12*d)}px Lato, sans-serif`; g.textBaseline = 'middle'; const showAll = BM.z > 0.1;
  for (const l of LANDMARKS) { const [sx, sy] = S(l.x, l.z); if (sx < -80 || sy < -20 || sx > W + 80 || sy > H + 20) continue;
    g.fillStyle = '#F9D58B'; g.strokeStyle = '#55415D'; g.lineWidth = 2*d; g.beginPath(); g.arc(sx, sy, 5*d, 0, 7); g.fill(); g.stroke();
    if (showAll || PLACES.includes(l)) { const w = g.measureText(l.name).width; g.fillStyle = 'rgba(85,65,93,.85)'; g.beginPath(); g.roundRect(sx + 9*d, sy - 10*d, w + 12*d, 20*d, 8*d); g.fill(); g.fillStyle = '#F8F3EA'; g.fillText(l.name, sx + 15*d, sy + 1*d); } }
  // other vehicles
  if (traffic && BM.z > 0.12) { g.fillStyle = 'rgba(248,243,234,.8)'; for (const p of traffic.nearPositions(700)) { const [sx, sy] = S(p[0], p[1]); g.fillRect(sx - d, sy - d, 2*d, 2*d); } }
  if (missions) missions.drawBig(g, S, d);
  if (decouverte) decouverte.drawBig(g, S, d);
  // me
  const [px, py] = S(player.x, player.z); g.save(); g.translate(px, py); g.rotate(player.yaw + Math.PI/2); g.fillStyle = '#F9D58B'; g.strokeStyle = '#55415D'; g.lineWidth = 3*d; g.beginPath(); g.moveTo(0, -13*d); g.lineTo(9*d, 10*d); g.lineTo(0, 5*d); g.lineTo(-9*d, 10*d); g.closePath(); g.fill(); g.stroke(); g.restore();
  g.fillStyle = 'rgba(85,65,93,.9)'; g.font = `700 ${Math.round(11*d)}px Lato, sans-serif`; g.fillStyle = '#F8F3EA'; g.textAlign = 'left';
  // scale bar
  const m = [50, 100, 200, 500, 1000, 2000].find(v => v*z > 70*d) || 2000, bx = 18*d, by = H - 46*d; g.strokeStyle = '#F8F3EA'; g.lineWidth = 3*d; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + m*z, by); g.moveTo(bx, by - 5*d); g.lineTo(bx, by + 5*d); g.moveTo(bx + m*z, by - 5*d); g.lineTo(bx + m*z, by + 5*d); g.stroke(); g.fillText(m >= 1000 ? (m/1000) + ' km' : m + ' m', bx, by - 12*d);
  BM.dirty = false;
}

// ---------------- game flow ----------------
function startPos() {
  const pl = LANDMARKS[sel.place], tried = new Set(); let best = null;   // prefer a road lane that drives straight toward the landmark, ~45 m before it
  for (let k = 0; k < 16; k++) {
    const n = graph.nearest(pl.x, pl.z, 260, e => !tried.has(e.id) && e.rank >= 2 && e.level === 0 && e.len > 40 && e.nl >= 1 && !e.bridge && !e.noCar && !e.spotBad); if (!n) break; tried.add(n.edge.id); const e = n.edge;
    for (let i = 3; i < e.n - 3; i++) { const x = graph.px(e, i), z = graph.pz(e, i), dx = pl.x - x, dz = pl.z - z, d = Math.hypot(dx, dz); if (d < 25 || d > 110) continue; const yaw = graph.heading(e, i), dot = (Math.cos(yaw)*dx + Math.sin(yaw)*dz)/d; if (dot < 0.8) continue; const s = Math.abs(d - 45) + (1 - dot)*40; if (!best || s < best.s) best = { x, z, yaw, s }; }
  }
  if (best) return best;
  let n = graph.nearest(pl.x, pl.z, 160, e => e.rank >= 2 && e.level === 0 && e.len > 40 && e.nl >= 1 && !e.noCar && !e.spotBad) || graph.nearest(pl.x, pl.z, 400, e => e.level === 0 && e.len > 30 && !e.noCar && !e.spotBad);
  const e = n.edge, i = Math.min(Math.max(n.i, 3), e.n - 4); const x = graph.px(e, i), z = graph.pz(e, i), yaw = graph.heading(e, i); return { x, z, yaw };
}
async function begin() {
  const sp = startPos(); world.update(sp.x, sp.z, true);
  await new Promise(res => { const t0 = performance.now(); const chk = () => { const loaded = world.tiles.size, want = Math.min(4, world.index.size); if ((world.tileAt(sp.x, sp.z) && world.loading.size === 0) || performance.now() - t0 > 12000) res(); else setTimeout(chk, 80); }; chk(); });
  if (foot && foot.on) foot.reset();   // nouvelle partie lancée depuis le menu alors qu'on était à pied : on abandonne proprement le mode à pied (sinon le joueur reste à pied loin de sa nouvelle voiture)
  if (player) { scene.remove(player.car.root); } if (cockpit) { cockpit.dispose(); cockpit = null; }
  const cols = models.kinds[sel.car].colors, color = cols[sel.ci % cols.length]; const g = world.ground(sp.x, sp.z, null) ?? 20; player = new Player(models, world, sel.car, color, { x: sp.x, y: g, z: sp.z }, sp.yaw); scene.add(player.car.root); cockpit = new Cockpit(scene, player, color); player.onCrash = (v) => { shake = Math.min(0.6, v*0.04); sound.crash(v); penalty(Math.min(8, Math.round(v*0.6)), 'Collision'); if (missions) missions.onCrash(v); if (police) police.noteCrash(); };
  player.car.setPose(sp.x, g, sp.z, sp.yaw, 0, 0); camPos.set(sp.x - Math.cos(sp.yaw)*8, g + 4, sp.z - Math.sin(sp.yaw)*8); camLook.set(sp.x, g + 1, sp.z); camYaw = sp.yaw;
  if (sel.time === 'auto') { atmo.hours = 9.5; atmo.auto = true; } else if (sel.time === 'reel') { atmo.hours = bamakoHours(); atmo.auto = false; } else { atmo.setPreset(sel.time); }
  atmo.update(0, new THREE.Vector3(sp.x, g, sp.z)); state.lights = null; state.score = 100; $('scoreVal').textContent = 100;
  if (traffic) traffic.start(sp, sel.traffic, player);
  if (!missions) missions = new Missions({ scene, world, graph, landmarks: LANDMARKS, toast, camera }); missions.attach(player, sel.car); missions.onRideDone = ok => { if (ok) missionDone(); }; if (!decouverte) decouverte = new Decouverte({ toast, getCash: () => missions && missions.ui, getAudio: () => sound.ctx, cinema: startCine }); if (!police) police = new Police({ scene, world, graph, models, sound, toast }); police.reset(); police.hush(false); if (ambience) ambience.hush(false); if (!signal) signal = new Signal(sound); signal.attach(player.car, sel.car);
  if (new URLSearchParams(location.search).has('debug')) window.__bd = { get hawkers() { return hawkers; }, input, missions, player, state, graph, world, traffic, camera, scene, facades, streetProps, reflections, get solarLamps() { return solarLamps; }, get bornes() { return bornes; }, get foot() { return foot; }, get roadGen() { return roadGen; }, get parking() { return parking; }, get atmo() { return atmo; }, get decouverte() { return decouverte; }, get cine() { return cine; } };
  $('menu').classList.add('hidden'); $('backGame').classList.add('hidden'); $('hud').classList.remove('hidden'); if (input.isTouch) $('touch').classList.remove('hidden'); state.running = true; state.paused = false; input.takeEdges(); checkOrientation(); input.calibrateTilt(); sound.setVehicle(sel.car); sound.start(); toast('Bonne route !', 'good', 2.5);
}
/** téléphone : écran dégagé — les boutons secondaires sont rangés derrière « ⋯ » ; seuls le klaxon et le frein à main restent à l'écran (les éléments sont déplacés, leurs actions sont inchangées) */
function setupTouchHud() {
  const top = $('topBtns'), tray = document.createElement('div'); tray.id = 'moreTray'; tray.className = 'hidden'; document.body.appendChild(tray);
  const more = document.createElement('button'); more.id = 'hudMore'; more.setAttribute('aria-label', 'Plus de commandes'); more.textContent = '⋯'; top.appendChild(more);
  const quick = document.createElement('div'); quick.id = 'quickBtns'; $('touch').appendChild(quick);
  { const x = $('btnExit'); if (x) quick.appendChild(x); }   // « Descendre » : tout en haut de la colonne, visible seulement à l'arrêt (voir OnFoot.carHud)
  for (const [id, icon, label] of [['btnHorn', '📯', 'Klaxon'], ['btnHand', '✋', 'Frein à main']]) { const b = $(id); if (!b) continue; b.textContent = icon; b.setAttribute('aria-label', label); b.title = label; quick.appendChild(b); }
  for (const id of ['btnCam', 'btnSigL', 'btnSigR', 'btnLights', 'btnTime', 'btnReset', 'btnCtl', 'btnTilt', 'hudRadio', 'hudMenu', 'hudFeedback']) { const b = $(id); if (b) tray.appendChild(b); }
  { const l = $('btnSigL'), r = $('btnSigR'); if (l) l.textContent = '◀ clign.'; if (r) r.textContent = 'clign. ▶'; }   // le tiroir a la place d'un vrai libellé
  document.body.classList.add('touchhud');
  const close = () => { tray.classList.add('hidden'); more.classList.remove('on'); };
  more.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (tray.classList.contains('hidden')) { tray.classList.remove('hidden'); more.classList.add('on'); } else close(); });
  tray.addEventListener('pointerup', () => setTimeout(close, 250));   // un peu de délai : le clic du bouton touché doit d'abord aboutir
  document.addEventListener('pointerdown', e => { if (!tray.classList.contains('hidden') && !tray.contains(e.target) && e.target !== more) close(); }, true);
}
/** commandes tactiles : 'wheel' (volant glissé) ou 'buttons' (◀ ▶). quiet : sans message. Choix mémorisé (bd_ctl). */
function setCtl(mode, quiet) {
  mode = mode === 'buttons' ? 'buttons' : 'wheel'; input.setCtl(mode); document.body.classList.toggle('ctl-buttons', mode === 'buttons');
  if (mode === 'buttons' && input.tilt.on) setTilt(false);   // l'inclinaison pilote le volant : incompatible avec les boutons
  document.querySelectorAll('#ctlList button').forEach(b => b.classList.toggle('on', b.dataset.c === mode));
  const b = $('btnCtl'); if (b) b.textContent = mode === 'buttons' ? '🛞 volant' : '◀▶ boutons';
  try { localStorage.setItem('bd_ctl', mode); } catch (e) {}
  if (!quiet) toast(mode === 'buttons' ? '◀ ▶ Boutons : touche les flèches pour tourner' : '🛞 Volant : glisse le doigt à gauche pour tourner', 'good', 2.4);
}
async function setTilt(on) {
  if (on) { const ok = await input.enableTilt(); if (!ok) { $('tilt').checked = false; $('btnTilt').classList.remove('on'); toast('Capteur d\'inclinaison indisponible sur cet appareil', 'bad', 3); return; } if (input.ctl === 'buttons') setCtl('wheel', true); toast('📱 Inclinaison activée : tiens le téléphone droit, puis tourne-le', 'good', 3); }
  else { input.disableTilt(); const w = $('wheel'); if (w) w.style.transform = 'rotate(0deg)'; toast(input.ctl === 'buttons' ? 'Boutons à l\'écran' : 'Volant à l\'écran', '', 1.6); }
  $('tilt').checked = on; $('btnTilt').classList.toggle('on', on); try { localStorage.setItem('tilt', on ? '1' : '0'); } catch (e) {}
}
function goFullscreen() {   // téléphones : plein écran (barre du navigateur masquée) puis verrouillage en paysage — Android/Chrome ; iPhone/Safari ne propose ni l'un ni l'autre (voir l'astuce « écran d'accueil »)
  if (!input.isTouch || document.fullscreenElement || document.webkitFullscreenElement) return; const el = document.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen; if (!f) return;
  const lock = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} };
  try { const p = f.call(el, { navigationUI: 'hide' }); if (p && p.then) p.then(lock, () => {}); else lock(); } catch (e) {}
}
function setupEntryFullscreen() {   // dès le premier toucher (le navigateur exige un geste) ; on réessaie tant que le plein écran n'est pas actif
  if (!input.isTouch) return; const go = () => goFullscreen(); addEventListener('pointerdown', go, true); addEventListener('touchend', go, true);
  document.addEventListener('fullscreenchange', () => { checkOrientation(); });
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone && !document.fullscreenEnabled && !document.webkitFullscreenEnabled; let seen = false; try { seen = localStorage.getItem('bd_ios_tip') === '1'; } catch (e) {}
  if (ios && !seen) { const t = document.createElement('div'); t.id = 'iosTip'; t.innerHTML = '<span>Pour jouer en plein écran : touche <b>Partager</b> puis <b>Sur l\u2019écran d\u2019accueil</b>, et lance le jeu depuis cette icône.</span><button aria-label="Fermer">\u2715</button>'; t.querySelector('button').onclick = () => { t.remove(); try { localStorage.setItem('bd_ios_tip', '1'); } catch (e) {} }; document.body.appendChild(t); }
}
function pause(on) { if (!state.running) return; pauseSpeech(on); if (police) police.hush(on); if (ambience) ambience.hush(on); if (BM.open) closeMap(); state.paused = on; if (foot) foot.suspend(on); if (!on) input.takeEdges(); $('pause').classList.toggle('hidden', !on); if (on) { sound.horn(false); input.keys.clear(); const T = input.touch; T.gas = T.brake = 0; T.hand = false; T.steer = 0; T.active = false; input.ptr.clear(); } }
function toMenu() { pause(false); stopSpeech(); if (police) police.hush(true); if (ambience) ambience.hush(true); if (missions) missions.ui.card.style.visibility = 'hidden'; if (decouverte) decouverte.hideCard(); if (cine && cine.on) { cine.abort(); if (decouverte) { decouverte._cineStop = null; decouverte.hideCard(); } } state.running = false; if (foot) foot.suspend(true); $('hud').classList.add('hidden'); $('touch').classList.add('hidden'); $('menu').classList.remove('hidden'); showViewNow('home'); if (player) $('backGame').classList.remove('hidden'); sound.horn(false); sessionEnded(); }
function backToGame() { if (!player) return; if (police) police.hush(false); if (ambience) ambience.hush(false); if (missions) missions.ui.card.style.visibility = ''; showViewNow('home'); $('menu').classList.add('hidden'); $('hud').classList.remove('hidden'); if (input.isTouch) $('touch').classList.remove('hidden'); state.running = true; state.paused = false; if (foot) foot.suspend(false); input.takeEdges(); checkOrientation(); }

// ---------------- parcours : accueil → garage → moment → départ ----------------
const BLURB = { taxi: 'Le jaune de Bamako, partout, tout le temps.', sedan: 'Confortable et stable sur les grands boulevards.', suv: 'Haut sur roues, il passe partout.', pickup: 'Une grande benne pour tout transporter.', sotrama: 'Le minibus vert, toujours plein de monde.', truck: 'Lent, lourd, impressionnant.', moto: 'Agile, parfaite pour se faufiler dans la ville.', tricycle: 'Le katakatani des marchés, toujours plein à craquer.' };
const bamakoHours = () => { const d = new Date(); return d.getUTCHours() + d.getUTCMinutes()/60; };           // Bamako = UTC+0, toute l'année
const modeOfHours = h => h >= 6.2 && h < 17 ? 'jour' : (h >= 17 && h < 19.3) || (h >= 5.3 && h < 6.2) ? 'soir' : 'nuit';
const hhmm = h => String(Math.floor(h) % 24).padStart(2, '0') + ':' + String(Math.floor((h % 1)*60)).padStart(2, '0');
// transitions dessin animé entre menus (variées : bandes, bandes verticales, iris, volets) ; le drapeau du Mali « pop » au milieu, la vue change à mi-course
let _tr = null, _trBusy = false, _trLast = '';
const CAR_SND = { taxi: 'TAXI TAXI !', sedan: 'VROUM !', suv: 'VROOOM !', pickup: 'BRRR BRRR !', sotrama: 'RAILLE DAAA !', truck: 'BROOOOM !', moto: 'VRRRROUM !', tricycle: 'TOUF TOUF TOUF !' };
const TR_KINDS = { h: 330, v: 330, iris: 400, shutters: 460 };
function showView(v) {
  const m = $('menu'); if (!m || m.dataset.view === v || _trBusy || matchMedia('(prefers-reduced-motion: reduce)').matches || m.classList.contains('hidden')) return showViewNow(v);
  if (!_tr) { _tr = document.createElement('div'); _tr.id = 'toonWipe'; _tr.innerHTML = '<i></i><i></i><i></i>' + '<s></s>'.repeat(7) + '<q></q><u></u><div class="car"><em></em><img alt=""></div>'; _tr.querySelectorAll('s').forEach((e, k) => e.style.setProperty('--d', (k*0.03) + 's')); document.body.appendChild(_tr); }
  if (m.dataset.view === 'garage' && v === 'moment' && garage && sel && sel.car) {          // départ du garage : le véhicule choisi traverse l'écran
    const url = garage.snap(); if (url) {
      _tr.dataset.t = 'h'; _tr.dataset.car = sel.car; _tr.querySelector('.car img').src = url; _tr.querySelector('.car em').textContent = CAR_SND[sel.car] || 'VROUM !';
      _trBusy = true; _tr.className = 'in'; setTimeout(() => { showViewNow(v); _tr.className = 'out'; setTimeout(() => { _tr.className = ''; delete _tr.dataset.car; _trBusy = false; }, 560); }, 640); return;
    }
  }
  const ks = Object.keys(TR_KINDS).filter(k => k !== _trLast), k = _trLast = ks[(Math.random()*ks.length) | 0], t = TR_KINDS[k];
  _trBusy = true; _tr.dataset.t = k; _tr.className = 'in'; setTimeout(() => { showViewNow(v); _tr.className = 'out'; setTimeout(() => { _tr.className = ''; _trBusy = false; }, t + 60); }, t);
}
function showViewNow(v) {
  if (typeof PAD !== 'undefined' && PAD.cur) padSetFocus(null);
  $('menu').dataset.view = v; if (heroUI) { if (v === 'hero') heroUI.start(); else heroUI.stop(); } if (garage) { if (v === 'garage') { garage.start(); garageFill(); } else garage.stop(); } if (v === 'moment') momentFill(); if (v === 'depart') recapFill();
}
function garageFill() {
  const k = sel.car, i = KINDS.indexOf(k), P = PHYS[k], cols = models.kinds[k].colors; garage.show(k, sel.ci);
  $('gCount').textContent = (i + 1) + ' / ' + KINDS.length; $('gName').textContent = NAMES[k]; $('gBlurb').textContent = BLURB[k];
  const pc = (v, lo, hi) => Math.round(100*Math.max(0.08, Math.min(1, (v - lo)/(hi - lo))));
  const st = [['Vitesse', pc(P.vmax, 15, 52)], ['Maniabilité', Math.round((pc(P.steer, 0.45, 0.62) + pc(P.a0, 1.5, 8))/2)], ['Gabarit', pc(Math.log(P.mass), Math.log(150), Math.log(7500))]];
  $('gStats').innerHTML = st.map(([n, v]) => '<div><span>' + n + '</span><div class="bar"><i style="width:' + v + '%"></i></div></div>').join('');
  $('gDots').innerHTML = KINDS.map((_, j) => '<i class="' + (j === i ? 'on' : '') + '"></i>').join('');
  const sw = $('gSwatch'); sw.innerHTML = ''; cols.forEach((c, j) => { const b = document.createElement('button'); b.style.background = 'rgb(' + c.map(x => Math.round(Math.pow(x, 1/2.2)*255)).join(',') + ')'; b.setAttribute('aria-label', 'Couleur ' + (j + 1)); if (j === sel.ci % cols.length) b.classList.add('on'); b.onclick = () => { sel.ci = j; garageFill(); }; sw.appendChild(b); }); sw.style.display = cols.length > 1 ? 'flex' : 'none';
}
function garageStep(d) { const i = (KINDS.indexOf(sel.car) + d + KINDS.length) % KINDS.length; sel.car = KINDS[i]; sel.ci = 0; garageFill(); }
const MOMENTS = [
  { t: 'reel', name: 'Comme à Bamako maintenant', sub: () => 'Il est ' + hhmm(bamakoHours()) + ' à Bamako : ' + { jour: 'plein jour', soir: 'le soir tombe', nuit: 'il fait nuit' }[modeOfHours(bamakoHours())] + '. La ville est comme dehors.', tag: true },
  { t: 'jour', name: 'Jour', sub: () => 'Plein soleil, ombres nettes, circulation dense.' },
  { t: 'soir', name: 'Soir', sub: () => 'Coucher de soleil, lampadaires qui s’allument, chauves-souris.' },
  { t: 'nuit', name: 'Nuit', sub: () => 'Phares, vitrines éclairées, balises rouges, étoiles.' },
  { t: 'auto', name: 'Cycle automatique', sub: () => 'Le temps passe : tu vois le jour se coucher puis la nuit.' }];
const SKY = {
  jour: { sil: '#323536', top: '#86ADD4', bot: '#F4E0BD', b1: '#C9A68C', b2: '#A98269', gr: '#BE8A62', sx: 540, sy: 130, sun: 1, moon: 0, star: 0, win: 0, bat: 0, tail: 0, p: 'Jour', k: ['Ombres nettes', 'Trafic maximal'] },
  soir: { sil: '#323536', top: '#55415D', bot: '#EE9A5A', b1: '#7A5C6C', b2: '#6A4F63', gr: '#8C5E4E', sx: 420, sy: 330, sun: .95, moon: 0, star: .25, win: .55, bat: 1, tail: .9, p: 'Soir', k: ['Lampadaires allumés', 'Chauves-souris'] },
  nuit: { sil: '#323536', top: '#14102A', bot: '#3B2C5A', b1: '#2E2640', b2: '#262036', gr: '#2D2530', sx: 540, sy: 130, sun: 0, moon: 1, star: 1, win: 1, bat: 1, tail: 1, p: 'Nuit', k: ['Phares et vitrines', 'Balises rouges'] } };
function momentFill() {
  const box = $('mOpts'); box.innerHTML = '';
  MOMENTS.forEach(m => { const b = document.createElement('button'); b.className = 'opt' + (sel.time === m.t ? ' on' : ''); b.innerHTML = '<b>' + m.name + (m.tag ? '<em>Conseillé</em>' : '') + '</b><span>' + m.sub() + '</span>'; b.onclick = () => { sel.time = m.t; momentFill(); }; box.appendChild(b); });
  if (meteo) meteo.buildMenu(box);   // pastilles « Météo » (js/meteo.js)
  const mode = sel.time === 'reel' ? modeOfHours(bamakoHours()) : sel.time === 'auto' ? 'soir' : sel.time, P = SKY[mode];
  const clock = sel.time === 'reel' ? hhmm(bamakoHours()) : sel.time === 'auto' ? '17:10' : { jour: '12:00', soir: '18:30', nuit: '22:00' }[mode];
  const c = models.kinds[sel.car].colors[sel.ci % models.kinds[sel.car].colors.length], rgb = 'rgb(' + c.map(x => Math.round(Math.pow(x, 1/2.2)*255)).join(',') + ')';
  const win = [[46, 320], [70, 350], [146, 300], [170, 340], [540, 320], [570, 360], [636, 350], [232, 360], [440, 330]].map(([x, y]) => '<rect x="' + x + '" y="' + y + '" width="10" height="12"/>').join('');
  $('mPrev').innerHTML = '<svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="skg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + P.top + '"/><stop offset=".72" stop-color="' + P.bot + '"/></linearGradient><radialGradient id="gl"><stop offset="0" stop-color="#FFE6A8" stop-opacity=".95"/><stop offset="1" stop-color="#FFE6A8" stop-opacity="0"/></radialGradient></defs>'
    + '<rect width="700" height="600" fill="url(#skg)"/><g fill="#fff" opacity="' + P.star + '"><circle cx="90" cy="70" r="2"/><circle cx="210" cy="130" r="1.6"/><circle cx="330" cy="50" r="2"/><circle cx="470" cy="110" r="1.6"/><circle cx="600" cy="60" r="2.2"/><circle cx="150" cy="190" r="1.5"/></g>'
    + '<circle cx="' + P.sx + '" cy="' + P.sy + '" r="120" fill="url(#gl)" opacity="' + P.sun + '"/><circle cx="' + P.sx + '" cy="' + P.sy + '" r="42" fill="#FFF3CF" opacity="' + P.sun + '"/><circle cx="560" cy="120" r="34" fill="#F4EEDD" opacity="' + P.moon + '"/><circle cx="574" cy="112" r="30" fill="' + P.top + '" opacity="' + P.moon + '"/>'
    + '<defs><mask id="skm" maskUnits="userSpaceOnUse" x="0" y="265" width="700" height="206"><image href="icons/skyline.png" x="0" y="265.5" width="700" height="204.5" preserveAspectRatio="none"/></mask></defs>'
    + '<rect x="0" y="265" width="700" height="206" fill="' + P.sil + '" mask="url(#skm)"/>'
    + '<rect y="470" width="700" height="130" fill="' + P.gr + '"/><polygon points="270,470 430,470 640,600 60,600" fill="#3F3A48"/><polygon points="346,478 354,478 372,600 328,600" fill="#F8F3EA" opacity=".8"/>'
    + '<g opacity="' + P.win + '"><circle cx="234" cy="431" r="34" fill="url(#gl)" opacity=".9"/><circle cx="459" cy="431" r="34" fill="url(#gl)" opacity=".9"/><circle cx="651" cy="431" r="34" fill="url(#gl)" opacity=".9"/></g>'
    + '<g opacity="' + P.bat + '" fill="#2B2233"><path d="M120 120 q10 -12 20 0 q10 -12 20 0 q-10 4 -20 10 q-10 -6 -20 -10z"/><path d="M420 80 q8 -10 16 0 q8 -10 16 0 q-8 3 -16 8 q-8 -5 -16 -8z"/><path d="M270 170 q8 -10 16 0 q8 -10 16 0 q-8 3 -16 8 q-8 -5 -16 -8z"/></g>'
    + '<g transform="translate(250 506)"><rect width="200" height="80" rx="22" fill="' + rgb + '" stroke="#2B2030" stroke-width="3"/><rect x="26" y="12" width="140" height="30" rx="10" fill="#4C5E73"/><rect x="10" y="52" width="26" height="12" rx="4" fill="#C23B35" opacity="' + P.tail + '"/><rect x="164" y="52" width="26" height="12" rx="4" fill="#C23B35" opacity="' + P.tail + '"/></g></svg>'
    + '<div class="mClock"><b>' + clock + '</b><small>' + (sel.time === 'auto' ? 'Le temps s’écoule' : P.p) + '</small></div><div class="mPerks"><span>' + P.k[0] + '</span><span>' + P.k[1] + '</span></div>';
}
function recapFill() {
  const m = MOMENTS.find(x => x.t === sel.time); $('recap').innerHTML = '<b>' + NAMES[sel.car] + '</b><b>' + (sel.time === 'reel' ? 'Bamako maintenant' : m.name) + '</b><button data-go="garage">Modifier</button>';
}
function setupFlow() {
  garage = new Garage($('garageCv'), models); heroUI = setupHeroCreator($('vHero'), () => showView('garage')); $('heroBtn').onclick = () => showView('hero'); $('heroBtn').disabled = false;
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => showView(b.dataset.go)); $('recap').onclick = e => { const b = e.target.closest('button'); if (b) showView(b.dataset.go); };
  $('gPrev').onclick = () => garageStep(-1); $('gNext').onclick = () => garageStep(1); $('gOk').onclick = () => showView('moment'); $('mOk').onclick = () => showView('depart');
  window.addEventListener('keydown', e => {
    if ($('menu').classList.contains('hidden')) return; const v = $('menu').dataset.view;
    if (v === 'hero') { if (e.code === 'Escape') showView('home'); else if (e.code === 'ArrowLeft') heroUI.step(-1); else if (e.code === 'ArrowRight') heroUI.step(1); else if (e.code === 'Enter') heroUI.ok(); }
    else if (v === 'garage') { if (e.code === 'ArrowLeft') garageStep(-1); else if (e.code === 'ArrowRight') garageStep(1); else if (e.code === 'Enter') showView('moment'); else if (e.code === 'Escape') showView('home'); }
    else if (v === 'moment') { if (e.code === 'Enter') showView('depart'); else if (e.code === 'Escape') showView('garage'); }
    else if (v === 'depart') { if (e.code === 'Escape') showView('moment'); }
  });
}

// ---------------- manette dans les menus : croix directionnelle = se déplacer, X (ou A / ✕) = valider, B = retour ----------------
const PAD = { prev: {}, cur: null };
const padVisible = el => !!el && el.getClientRects().length > 0;
function padContainer() {
  if ($('nameGate')) return null;
  if ($('fbGate')) return $('fbGate');
  if (!$('pause').classList.contains('hidden')) return $('pause');
  if (!$('menu').classList.contains('hidden')) return { home: $('vHome'), hero: $('vHero'), garage: $('vGarage'), moment: $('vMoment'), depart: $('vDepart') }[$('menu').dataset.view] || null;
  return null;
}
function padSetFocus(el) { if (PAD.cur) PAD.cur.classList.remove('padFocus'); PAD.cur = el; if (el) { el.classList.add('padFocus'); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
function padMove(box, dir) {
  const items = [...box.querySelectorAll('button:not(:disabled), input[type=checkbox], input[type=range]')].filter(padVisible);
  if (!items.length) return;
  if (!PAD.cur || !items.includes(PAD.cur)) { const pref = ['play', 'resume', 'go', 'gOk'].map(id => items.find(e => e.id === id)).find(Boolean) || items.find(e => e.classList.contains('on')) || items[0]; padSetFocus(pref); return; }
  const r0 = PAD.cur.getBoundingClientRect(), cx = r0.left + r0.width/2, cy = r0.top + r0.height/2; let best = null, bs = 1e9;
  for (const e of items) { if (e === PAD.cur) continue; const r = e.getBoundingClientRect(), dx = r.left + r.width/2 - cx, dy = r.top + r.height/2 - cy;
    const ok = dir === 'left' ? dx < -4 : dir === 'right' ? dx > 4 : dir === 'up' ? dy < -4 : dy > 4; if (!ok) continue;
    const sc = (dir === 'left' || dir === 'right') ? Math.abs(dx) + 2.5*Math.abs(dy) : Math.abs(dy) + 2.5*Math.abs(dx); if (sc < bs) { bs = sc; best = e; } }
  if (best) padSetFocus(best);
}

// ---- détection de la manette : message à l'écran + mode diagnostic (ouvre le jeu avec ?pad=1)
function padNote(msg) { let n = $('padNote'); if (!n) { n = document.createElement('div'); n.id = 'padNote'; document.body.appendChild(n); } n.textContent = msg; n.classList.add('show'); clearTimeout(padNote.t); padNote.t = setTimeout(() => n.classList.remove('show'), 3500); }
addEventListener('gamepadconnected', e => padNote('🎮 Manette connectée : ' + (e.gamepad.id || '').slice(0, 40)));
addEventListener('gamepaddisconnected', () => padNote('Manette déconnectée'));
const PAD_DEBUG = new URLSearchParams(location.search).has('pad');
function padDebug() { if (!PAD_DEBUG) return; let d = $('padDbg'); if (!d) { d = document.createElement('pre'); d.id = 'padDbg'; document.body.appendChild(d); } const gp = readPad(); const all = navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected).map(g => g.index + ': ' + g.id.slice(0, 34) + ' [' + (g.mapping || 'vide') + ', ' + g.buttons.length + ' boutons, ' + g.axes.length + ' axes]').join('\n') : ''; d.textContent = gp ? 'manettes vues:\n' + all + '\nutilisée: ' + gp.id.slice(0, 40) + '\nmapping: ' + (gp.mapping || '(vide)') + '\nboutons: ' + gp.buttons.map((b, i) => b.pressed ? i : '').filter(x => x !== '').join(' ') + '\naxes: ' + gp.axes.map(x => x.toFixed(2)).join(' ') : 'Aucune manette détectée.\nAppuie sur un bouton de la manette (le navigateur ne la voit qu’après un premier appui).'; }
function padLoop() { requestAnimationFrame(padLoop); try { padMenu(); padDebug(); } catch (e) { if (!padLoop.err) { padLoop.err = 1; console.warn('manette', e); } } }
requestAnimationFrame(padLoop);
function padMenu() {
  const gp = readPad(); if (!gp) { PAD.seen = false; return; }
  if (!PAD.seen) { PAD.seen = true; PAD.warm = performance.now() + 500; }   // ignore l'appui qui vient de « réveiller » la manette
  const edge = i => { const d = !!(gp.buttons[i] && gp.buttons[i].pressed), e = d && !PAD.prev[i]; PAD.prev[i] = d; return e; };
  const up = edge(12), down = edge(13), left = edge(14), right = edge(15), a0 = edge(0), a2 = edge(2), ok = a0 || a2, back = edge(1);
  if (performance.now() < PAD.warm) return;
  if ($('nameGate')) { if (up || down || left || right || ok || back) padNote('Tape ton nom au clavier ou \u00e0 l\u2019\u00e9cran, puis valide : la manette ne sait pas \u00e9crire.'); return; }
  const start = edge(9); if (start && state.running) { pause(!state.paused); return; }   // Start = pause / reprise
  if (EX.on) { if (back) $('exQuit').click(); return; }
  const box = padContainer(); if (!box) { if (PAD.cur) padSetFocus(null); return; }
  if (!(up || down || left || right || ok || back)) return;
  if (box.id === 'vGarage') {                                        // garage : gauche / droite = véhicule précédent / suivant (ou pastilles de couleur si elles sont sélectionnées)
    const sw = PAD.cur && PAD.cur.parentElement && PAD.cur.parentElement.id === 'gSwatch';
    if ((left || right) && !sw) { garageStep(left ? -1 : 1); return; }
    if ((left || right) && sw) { padMove(box, left ? 'left' : 'right'); return; }
  }
  if (ok) { if (PAD.cur && padVisible(PAD.cur) && box.contains(PAD.cur)) PAD.cur.click(); else padMove(box, 'down'); return; }
  if (back) { const b = box.id === 'pause' ? $('resume') : [...box.querySelectorAll('.back')].find(padVisible); if (b) b.click(); return; }
  padMove(box, up ? 'up' : down ? 'down' : left ? 'left' : 'right');
}
addEventListener('pointerdown', () => { if (PAD.cur) padSetFocus(null); }, true);
function buildMenu() {
  setupFlow();
  const pl = $('placeList'); PLACES.forEach((p, i) => { const b = document.createElement('button'); b.textContent = p.name; if (i === sel.place) b.classList.add('on'); b.onclick = () => { sel.place = i; [...pl.children].forEach(c => c.classList.toggle('on', c === b)); }; pl.appendChild(b); });
  const chips = (id, key, attr, conv = v => v) => { const box = $(id); box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; sel[key] = conv(b.dataset[attr]); [...box.children].forEach(c => c.classList.toggle('on', c === b)); }; };
  chips('trafficList', 'traffic', 'v', parseFloat); chips('qualList', 'quality', 'q');
  { const ll = $('langList'); if (ll) [...ll.children].forEach(b => { b.classList.toggle('on', b.dataset.l === getLang()); b.onclick = () => { setLang(b.dataset.l); [...ll.children].forEach(c => c.classList.toggle('on', c === b)); }; }); }   // langue des clients : français / bambara
  $('play').onclick = () => { goFullscreen(); if (heroSeen()) showView('garage'); else { markHeroSeen(); showView('hero'); } };
  $('go').onclick = async () => { goFullscreen(); $('go').disabled = true; $('go').textContent = 'Chargement…'; if (sel.quality !== 'auto' && PROFILES[sel.quality] !== prof) { reloadWithQuality(); return; } await begin(); $('go').textContent = "▶ C'EST PARTI"; $('go').disabled = false; };
  loadVoices(); { const vv = $('voiceVol'); if (vv) { vv.value = getVolume(); vv.oninput = () => setVolume(vv.value); } }   // voix bambara pré-générées : liste + volume (séparé de la radio)
  $('resume').onclick = () => { pause(false); input.calibrateTilt(); }; $('toMenu').onclick = toMenu; $('backGame').onclick = backToGame; $('hudPause').onclick = () => pause(!state.paused); $('hudMenu').onclick = () => { pause(true); };
  setupRadio(); $('exploreBtn').onclick = startExplore; setupExplore();
  $('fsBtn').onclick = () => { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el); };
  if (input.isTouch) { setupTouchHud(); $('helpPC').classList.add('hidden'); $('helpTouch').classList.remove('hidden'); if (typeof DeviceOrientationEvent !== 'undefined') $('tiltRow').classList.remove('hidden'); $('tilt').onchange = e => setTilt(e.target.checked); $('btnTilt').addEventListener('pointerdown', e => { e.preventDefault(); setTilt(!input.tilt.on); });
    $('ctlRow').classList.remove('hidden'); document.querySelectorAll('#ctlList button').forEach(b => { b.onclick = () => setCtl(b.dataset.c); }); $('btnCtl').addEventListener('pointerdown', e => { e.preventDefault(); setCtl(input.ctl === 'buttons' ? 'wheel' : 'buttons'); });
    { let m = 'wheel'; try { m = localStorage.getItem('bd_ctl') === 'buttons' ? 'buttons' : 'wheel'; } catch (e) {} setCtl(m, true); }
  } else { $('btnTilt').classList.add('hidden'); $('btnCtl').classList.add('hidden'); }
}
// Changer de qualité = recharger la page avec ?q=… (reconstruire la scène en place cassait les chauves-souris, les piétons, etc. et figeait le jeu) ; le choix du joueur est gardé et la partie démarre toute seule.
function reloadWithQuality() { try { sessionStorage.setItem('bd_resume', JSON.stringify(sel)); } catch (e) {} $('go').textContent = 'Application de la qualité…'; const u = new URL(location.href); u.searchParams.set('q', sel.quality); location.replace(u.toString()); }
async function applyQuality(p) { prof = p; createRenderer(); const keep = { hours: atmo.hours, auto: atmo.auto }; while (scene.children.length) scene.remove(scene.children[0]); setupScene(); atmo.hours = keep.hours; atmo.auto = keep.auto; setupLights(); await world.init(); if (beaconGlow) { scene.add(beaconGlow); scene.add(beaconLight); } if (traffic) traffic.rebind(scene, world, prof); if (facades) facades.rebind(scene, world, prof); if (streetProps) streetProps.rebind(scene, world, prof); if (solarLamps) solarLamps.rebind(scene); if (bornes) bornes.rebind(scene); if (bats) { bats.max = prof.bats || 150; bats.rebind(scene, world); } if (player) scene.add(player.car.root); scene.add(camera); }

let last = performance.now(), fpsT = 0, depthT = 0;
function frame(now) {
  requestAnimationFrame(frame); let dt = Math.min((now - last)/1000, 0.06); last = now; if (!world) return; if (garage && garage.on) garage.frame(dt); if (heroUI && heroUI.on) heroUI.frame(dt);
  shared.uTime.value = now/1000;
  if (state.running && !state.paused && cine && cine.on) { cineFrame(dt);
  } else if (state.running && !state.paused) {
    const e = input.takeEdges(); if (e.pause) pause(true); if (e.cam) state.cam = (state.cam + 1) % 3; if (e.lights) { state.lights = state.lights === null ? !(lightK() > 0.35) : !state.lights; toast(state.lights ? 'Phares allumés' : 'Phares éteints', '', 1.2); } if (e.reset) { const sp = startPosNear(); player.reset(sp.x, sp.z, sp.yaw); toast('Remis sur la route', '', 1.4); } if (e.time) { const order = ['jour', 'soir', 'nuit']; const cur = atmo.elev > 0.2 ? 0 : atmo.elev > -0.08 ? 1 : 2; atmo.setPreset(order[(cur + 1) % 3]); toast('Moment : ' + order[(cur + 1) % 3], '', 1.4); }
    if (signal) { if (e.sigL) signal.toggle(-1); if (e.sigR) signal.toggle(1); }
    if (!foot && traffic && player) foot = new OnFoot({ world, input, getPlayer: () => player, getTraffic: () => traffic, getAtmo: () => atmo, getScene: () => scene, getHawkers: () => hawkers, toast }); if (foot && !foot.on) foot.carHud(player); if (foot && !foot.on && e.use && !state.paused) { foot.use(); e.use = false; } let inp = input.poll(dt); curInp = inp; if (foot && foot.on) { foot.update(dt, e); inp = foot.idleInput(inp); } const FF = foot && foot.on ? foot : player, fx = FF.x, fz = FF.z; if (signal) signal.update(dt, inp.steer, player.speed); if (missions) missions.update(dt, inp, { kmh: Math.round(player.speed*3.6), limit: curLimit }); if (decouverte) decouverte.update(dt, fx, fz, player.speed, !!(foot && foot.on)); player.world.night = lightK(); player.update(dt, inp, traffic); if (police) police.update(dt, player, traffic); world.update(fx, fz); if (roadField) { shared.uRD.value = prof.peds <= 150 ? 0 : 1; roadField.update(dt, fx, fz); } if (facades) facades.update(dt, fx, fz, scene); if (streetProps) streetProps.update(dt, fx, fz); if (solarLamps) solarLamps.update(dt, fx, fz); player.hornT = inp.horn ? 1 : 0;
    const horn = !(foot && foot.on) && (e.horn || input.keys.has('KeyH')); sound.horn(horn); if (horn) state.honk = 1;
    atmo.update(dt, camera.position.lengthSq() ? camera.position : player.car.root.position); flatFrame(atmo, scene, dt); updateNightLights(dt); updateCamera(dt); if (traffic) traffic.update(dt, lightK(), camera); if (parking) parking.update(fx, fz); if (bornes) bornes.update(dt, fx, fz); if (hawkers) hawkers.update(dt, player); if (roadGen) roadGen.update(dt, fx, fz); if (foot) foot.bubbles(dt, camera); if (!ambience && sound.ctx) { ambience = new CityAmbience(sound); try { pnjSons = new PnjSons(sound, ambience, { getTraffic: () => traffic, getHawkers: () => hawkers, getPlayer: () => player, getFoot: () => foot, getCamera: () => camera, getMeteo: () => meteo, getAtmo: () => atmo }, prof); } catch (e) { console.warn('sons des PNJ :', e); pnjSons = null; } } if (ambience && traffic) { ambience.update(dt, player, traffic.agents); if (pnjSons) pnjSons.update(dt); } updateHud(dt);
    sound.update(player.speed, player.rpm, inp.throttle, player.drift, atmo.night); atmo.shadowR = prof.shadowR; shadowAt(foot && foot.on ? foot.pos : player.car.root.position);
  } else if (EX.on) { exploreFrame(dt);
  } else if (!state.running && world) { // menu: slow orbit above the city
    const t = now/1000*0.05, cx = LANDMARKS[sel.place].x, cz = LANDMARKS[sel.place].z; camera.position.set(cx + Math.cos(t)*160, 90, cz + Math.sin(t)*160); camera.lookAt(cx, 10, cz); world.update(cx, cz); atmo.shadowR = 170; atmo.update(dt, camera.position); flatFrame(atmo, scene, dt);
  }
  if (atmo) updateBeacons(now);
  if (bats && atmo) { const f = state.running && player ? player.car.root.position : EX.on ? _bf.set(EX.tx, EX.ty, EX.tz) : _bf.set(LANDMARKS[sel.place].x, 20, LANDMARKS[sel.place].z); bats.update(dt, f, atmo.elev, camera.position); }
  if (BM.open && (BM.dirty || (now|0) % 3 === 0)) drawBigMap();
  trimUploads();
  if (reflections && player && !FLAT) reflections.update(player);
  if (cockpit && cockpit.mirrors) cockpit.mirrors.render(renderer, scene, camera, prof === PROFILES.low ? 'low' : prof === PROFILES.high ? 'high' : 'med', reflections, dt);   // rétroviseurs : petits rendus vers l'arrière (js/mirrors.js), seulement en vue cabine
  if (toon) { try { toon.render(scene, camera, state.running && player ? Math.abs(player.speed) : 0, atmo ? Math.min(1, atmo.night || 0) : 0, dt); } catch (e) { console.warn('style dessin animé : erreur, on le reconstruit', e); toon = null; renderer.setRenderTarget(null); renderer.render(scene, camera); if ((window._toonFail = (window._toonFail || 0) + 1) <= 5) import('./toon.js').then(m => { toon = new m.Toon(renderer, prof.antialias ? 4 : 0); }).catch(err => console.warn('toon indisponible', err)); } } else renderer.render(scene, camera);   // style dessin animé : js/toon.js
  if (prof.shadows && (depthT -= dt) <= 0) { depthT = 1; sweepDepth(scene); }
  fpsT += dt; const f = dyn.tick(dt); if (f) state.fps = f; if (f && new URLSearchParams(location.search).has('fps')) { $('fps').classList.remove('hidden'); $('fps').textContent = Math.round(f) + ' fps · x' + dyn.cur.toFixed(2) + ' · tiles ' + world.tiles.size + (traffic ? ' · ai ' + traffic.count : ''); }
}
// ---------------- cinématique de découverte (js/cinematique.js) ----------------
/** appelé par Decouverte quand un monument est découvert : fige le jeu et lance le tour de caméra ; renvoie false si impossible */
function startCine(m, done) {
  if (!player || !camera || !world || BM.open) return false;
  if (!cine) cine = new Cinematique({ camera, scene, world });
  const look = new THREE.Vector3(); camera.getWorldDirection(look); look.multiplyScalar(20).add(camera.position);
  cineBack = { pos: camera.position.clone(), look };
  player.reset(player.x, player.z, player.yaw, player.y); sound.horn(false); if (foot) foot.suspend(true);   // la voiture s'arrête net : on repart à l'arrêt après la balade
  $('hud').classList.add('hidden'); $('touch').classList.add('hidden');
  cine.start(m, camera.position, look, () => {
    $('hud').classList.remove('hidden'); if (input.isTouch) $('touch').classList.remove('hidden'); if (foot) foot.suspend(false); input.takeEdges();
    camPos.copy(camera.position); camLook.copy(cineBack.look); done();
  });
  return () => { if (cine) cine.stop(); };   // appelé quand le joueur touche OK sur la fiche
}
/** pendant la cinématique : le jeu est en pause (voiture, missions, police, à pied), la ville continue de vivre */
function cineFrame(dt) {
  input.takeEdges(); const fx = player.x, fz = player.z, c = camera.position;
  world.update(fx, fz); if (roadField) roadField.update(dt, fx, fz); if (facades) facades.update(dt, fx, fz, scene); if (streetProps) streetProps.update(dt, fx, fz); if (solarLamps) solarLamps.update(dt, fx, fz);
  atmo.update(dt, c); flatFrame(atmo, scene, dt); updateNightLights(dt);
  if (traffic) traffic.update(dt, lightK(), camera); if (parking) parking.update(fx, fz); if (bornes) bornes.update(dt, fx, fz); if (hawkers) hawkers.update(dt, player); if (roadGen) roadGen.update(dt, fx, fz);
  if (ambience && traffic) { ambience.update(dt, player, traffic.agents); if (pnjSons) pnjSons.update(dt); }
  sound.update(0, 0, 0, 0, atmo.night);
  cine.update(dt, cineBack);
  atmo.shadowR = prof.shadowR; shadowAt(cine.on ? cine.center : player.car.root.position);
}
function startPosNear() { const nEj = e => !e.spotBad && !e.noCar;   /* pas sur une arête « niveau 0 » qui finit sur un pont / une rampe : à hauteur du sol on tomberait dans la tranchée sous le tablier (culée, échangeur) */
  const n = graph.nearest(player.x, player.z, 80, e => e.level === 0 && e.rank >= 1 && !e.bridge && nEj(e)) || graph.nearest(player.x, player.z, 400, e => e.level === 0 && !e.bridge && nEj(e)); const e = n.edge, i = Math.min(Math.max(n.i, 2), e.n - 3); return { x: graph.px(e, i), z: graph.pz(e, i), yaw: graph.heading(e, i) }; }


// ---------------- radio ----------------
const radio = new Radio();
async function setupRadio() {
  const list = $('radioList'), now = $('radioNow'); const render = () => { [...list.children].forEach(b => b.classList.toggle('on', radio.on && radio.station === b.dataset.id)); const t = radio.track; now.textContent = radio.status || (t ? '♪ ' + t.title + ' — ' + t.artist : 'Radio éteinte'); $('hudRadio').textContent = radio.on ? '📻 ♪' : '📻 Radio'; };
  radio.onChange = render; for (const st of await radio.stations()) { const b = document.createElement('button'); b.textContent = st.name; b.dataset.id = st.id; b.onclick = () => { if (sound.start) sound.start(); radio.unlock(); radio.play(st.id); }; list.appendChild(b); }
  $('hudRadio').onclick = () => $('radio').classList.toggle('hidden'); $('radioClose').onclick = () => $('radio').classList.add('hidden'); $('radioNext').onclick = () => { radio.unlock(); radio.next(); }; $('radioOff').onclick = () => radio.stop(); $('radioVolIn').oninput = e => radio.setVolume(+e.target.value); render();
}
// ---------------- 3D exploration: bird's-eye view of the city with signboards on the landmarks ----------------
const EX = { on: false, tx: -200, tz: 200, ty: 20, dist: 1500, yaw: -0.5, pitch: 0.95, sel: -1, ptr: new Map(), pinch: null, labels: [], saved: null, labT: 0, fly: null, timeIdx: 0 };
const MAJOR = 8, EX_TIMES = [['jour', '☀ Jour'], ['soir', '🌇 Soir'], ['nuit', '🌙 Nuit']];
function setupExplore() {
  const box = $('exLabels'); LANDMARKS.forEach((l, i) => { const d = document.createElement('div'); d.className = 'exLabel' + (i < MAJOR ? ' major' : ''); d.textContent = l.name; d.style.display = 'none'; d.onclick = e => { e.stopPropagation(); exSelect(i); }; d.onpointerdown = e => e.stopPropagation(); box.appendChild(d); EX.labels.push({ el: d, y: 30, vis: false }); });
  const pad = $('exPad'); pad.addEventListener('contextmenu', e => e.preventDefault());
  let down = null; pad.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; EX.fly = null; });
  pad.addEventListener('click', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; EX.sel = -1; $('exCard').classList.add('hidden'); EX.labels.forEach(l => l.el.classList.remove('on')); });
  $('exQuit').onclick = () => stopExplore(); $('exIn').onclick = () => exZoom(0.7); $('exOut').onclick = () => exZoom(1/0.7); $('exL').onclick = () => exOrbit(-0.45, 0); $('exR').onclick = () => exOrbit(0.45, 0);
  $('exUp').onclick = () => exOrbit(0, 0.2); $('exDown').onclick = () => exOrbit(0, -0.2);
  $('exTime').onclick = () => { EX.timeIdx = (EX.timeIdx + 1) % 3; atmo.setPreset(EX_TIMES[EX.timeIdx][0]); $('exTime').textContent = EX_TIMES[EX.timeIdx][1]; };
  $('exAR').onclick = () => { if (EX.sel >= 0) openAR(LANDMARKS[EX.sel].name); }; $('arClose').onclick = closeAR; $('arSheet').addEventListener('pointerdown', e => { if (e.target === $('arSheet')) closeAR(); });
  $('exDrive').onclick = () => { if (EX.sel < 0) return; sel.place = EX.sel; document.querySelectorAll('#placeList button').forEach((b, i) => b.classList.toggle('on', i === sel.place)); stopExplore(true); $('go').click(); };
}
const _off = new THREE.Vector3(), _sph = new THREE.Spherical();
function exZoom(f) { if (!EX.ctl) return; _off.copy(camera.position).sub(EX.ctl.target); const d = Math.max(EX.ctl.minDistance, Math.min(EX.ctl.maxDistance, _off.length()*f)); camera.position.copy(EX.ctl.target).addScaledVector(_off.normalize(), d); }
function exOrbit(dTheta, dPhi) { if (!EX.ctl) return; _off.copy(camera.position).sub(EX.ctl.target); _sph.setFromVector3(_off); _sph.theta += dTheta; _sph.phi = Math.max(EX.ctl.minPolarAngle, Math.min(EX.ctl.maxPolarAngle, _sph.phi - dPhi)); camera.position.copy(EX.ctl.target).add(_off.setFromSpherical(_sph)); }
function exSelect(i) { EX.sel = i; const l = LANDMARKS[i]; EX.labels.forEach((o, k) => o.el.classList.toggle('on', k === i)); $('exName').textContent = l.name; $('exCard').classList.remove('hidden'); $('exAR').classList.add('hidden'); hasAR(l.name).then(ok => { if (EX.sel === i) $('exAR').classList.toggle('hidden', !ok); }); EX.fly = { x: l.x, z: l.z, d: Math.min(camera.position.distanceTo(EX.ctl.target), 420) }; }
function startExplore() {
  if (!state.ready || EX.on) return; EX.on = true; state.running = false;
  EX.saved = { r: prof.tileRadius, far: atmo.fog.far, hours: atmo.hours, auto: atmo.auto }; prof.tileRadius = prof === PROFILES.low ? 1000 : 1500; atmo.fog.far = 3800; atmo.explore = true; atmo.auto = false; const tm = sel.time === 'reel' ? modeOfHours(bamakoHours()) : sel.time; EX.timeIdx = tm === 'soir' ? 1 : tm === 'nuit' ? 2 : 0; atmo.setPreset(EX_TIMES[EX.timeIdx][0]); $('exTime').textContent = EX_TIMES[EX.timeIdx][1];
  const pl = LANDMARKS[sel.place]; EX.tx = pl.x; EX.tz = pl.z; EX.focus = { x: pl.x, z: pl.z, y: -1e6, len: 0, vf: 0, yaw: 0 }; if (traffic) traffic.beginExplore(EX.focus); EX.dist = 1500; EX.pitch = 0.95; EX.sel = -1; EX.fly = null; $('exCard').classList.add('hidden'); EX.labels.forEach(l => l.el.classList.remove('on'));
  $('menu').classList.add('hidden'); $('hud').classList.add('hidden'); $('touch').classList.add('hidden'); $('explore').classList.remove('hidden'); camera.far = 9000; camera.fov = 55; camera.updateProjectionMatrix(); world.update(EX.tx, EX.tz, true);
  // orbit camera: 1 finger / left mouse = rotate, 2 fingers = pinch zoom + pan, wheel = zoom, right mouse = pan
  const g0 = world.ground(EX.tx, EX.tz, null) ?? 20; EX.ty = g0; camera.position.set(EX.tx - Math.cos(EX.yaw)*Math.cos(EX.pitch)*EX.dist, g0 + Math.sin(EX.pitch)*EX.dist, EX.tz - Math.sin(EX.yaw)*Math.cos(EX.pitch)*EX.dist);
  const c = EX.ctl = new OrbitControls(camera, $('exPad')); c.target.set(EX.tx, g0, EX.tz); c.enableDamping = true; c.dampingFactor = 0.09; c.rotateSpeed = 0.75; c.zoomSpeed = 1.1; c.panSpeed = 0.9; c.minDistance = 70; c.maxDistance = 3600; c.minPolarAngle = 0.12; c.maxPolarAngle = 1.46; c.screenSpacePanning = false; c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }; c.update();
}
function stopExplore(toGame) {
  if (!EX.on) return; EX.on = false; closeAR(); if (traffic) traffic.endExplore(toGame ? null : player); if (EX.ctl) { EX.ctl.dispose(); EX.ctl = null; } $('explore').classList.add('hidden'); prof.tileRadius = EX.saved.r; atmo.fog.far = EX.saved.far; atmo.explore = false; atmo.auto = EX.saved.auto; if (!toGame) atmo.hours = EX.saved.hours; camera.far = 6000; camera.fov = 64; camera.updateProjectionMatrix(); world.update(EX.tx, EX.tz, true);
  if (!toGame) { $('menu').classList.remove('hidden'); if (player) $('backGame').classList.remove('hidden'); }
}
const _v = new THREE.Vector3(), _bf = new THREE.Vector3();
// carte d'ombres : le centre est calé sur la grille des texels de la carte (plan perpendiculaire à la lumière), sinon les bords des ombres « nagent » et scintillent à chaque déplacement
const _sf = new THREE.Vector3(), _sr = new THREE.Vector3(), _su = new THREE.Vector3(), _sp = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
function shadowAt(p) {
  _sp.copy(p); const tx = prof.shadows && prof.shadowSize ? 2*atmo._sr/prof.shadowSize : 0;
  if (tx > 0) { _sf.copy(atmo.keyDir).negate(); _sr.crossVectors(_sf, _UP).normalize(); _su.crossVectors(_sr, _sf).normalize(); const a = _sp.dot(_sr), b = _sp.dot(_su); _sp.addScaledVector(_sr, Math.round(a/tx)*tx - a).addScaledVector(_su, Math.round(b/tx)*tx - b); }
  atmo.sun.position.copy(_sp).addScaledVector(atmo.keyDir, atmo._sr*2 + 170); atmo.sun.target.position.copy(_sp);
}
function exploreFrame(dt) {
  const c = EX.ctl; if (!c) return; const T = c.target;
  if (EX.fly) { const k = 1 - Math.exp(-dt*4), dx = (EX.fly.x - T.x)*k, dz = (EX.fly.z - T.z)*k; T.x += dx; T.z += dz; camera.position.x += dx; camera.position.z += dz; _off.copy(camera.position).sub(T); const d = _off.length(), nd = d + (EX.fly.d - d)*k; camera.position.copy(T).addScaledVector(_off.normalize(), nd); if (Math.abs(EX.fly.x - T.x) + Math.abs(EX.fly.z - T.z) < 2) EX.fly = null; }
  const g = world.ground(T.x, T.z, null); if (g !== null) { const dy = (g - T.y)*Math.min(1, dt*3); T.y += dy; camera.position.y += dy; }
  input.poll(dt);   // lit la manette (sticks / croix) même hors conduite
  { const L = input.look; if (L.mx || L.my) { /* stick gauche : balade au-dessus de la ville, dans l'axe de la caméra */ EX.fly = null; let fx = T.x - camera.position.x, fz = T.z - camera.position.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl; const sp = (60 + EX.dist*0.55)*dt, mx = (fx*-L.my + -fz*L.mx)*sp, mz = (fz*-L.my + fx*L.mx)*sp; T.x += mx; T.z += mz; camera.position.x += mx; camera.position.z += mz; } }
  { const L = input.look; if (L.on || L.zoom) { _off.copy(camera.position).sub(T); const sp = new THREE.Spherical().setFromVector3(_off); sp.theta -= L.x*dt*1.6; sp.phi = Math.max(0.12, Math.min(1.5, sp.phi + L.y*dt*0.9)); sp.radius = Math.max(60, Math.min(6000, sp.radius*(1 - L.zoom*dt*0.9))); camera.position.copy(T).add(_off.setFromSpherical(sp)); } }
  c.update(); const gc = world.ground(camera.position.x, camera.position.z, null); if (gc !== null && camera.position.y < gc + 25) camera.position.y = gc + 25;
  EX.tx = T.x; EX.tz = T.z; EX.ty = T.y; EX.dist = camera.position.distanceTo(T);
  world.update(EX.tx, EX.tz); atmo.shadowR = Math.max(150, Math.min(1100, EX.dist*0.62)); atmo.update(dt, camera.position); flatFrame(atmo, scene, dt); shadowAt(T);
  if (traffic && EX.focus) { EX.focus.x = T.x; EX.focus.z = T.z; traffic.scale = Math.max(1, Math.min(3.5, EX.dist/400)); traffic.setNight(atmo.night); traffic.update(dt, atmo.night, camera); }
  EX.labT -= dt; const refresh = EX.labT <= 0; if (refresh) EX.labT = 1; camera.updateMatrixWorld(); const W = innerWidth, H = innerHeight;
  LANDMARKS.forEach((l, i) => { const o = EX.labels[i]; if (refresh) { const gy = world.ground(l.x, l.z, null); if (gy !== null) o.y = gy + 55; }
    _v.set(l.x, o.y, l.z); const d = camera.position.distanceTo(_v); _v.project(camera); const vis = _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.08 && _v.y > -1.05 && _v.y < 1.1 && (i < MAJOR || d < 2800);
    if (vis !== o.vis) { o.vis = vis; o.el.style.display = vis ? '' : 'none'; } if (vis) { const sc = Math.max(0.72, Math.min(1.15, 900/Math.max(d, 1) + 0.45)); o.el.style.transform = `translate(${((_v.x + 1)/2*W).toFixed(1)}px, ${((1 - _v.y)/2*H).toFixed(1)}px) translate(-50%,-100%) scale(${sc.toFixed(2)})`; o.el.style.zIndex = Math.round(10000 - d); }
  });
}

// ---------------- boot ----------------
(async function boot() {
  input = new Input(document.body); if (input.isTouch) document.body.classList.add('touch'); setupEntryFullscreen(); checkOrientation(); sound = new Sound(); createRenderer(); setupScene(); setupLights(); const prog = (f, t) => { $('loadFill').style.width = $('splashFill').style.width = Math.round(f*100) + '%'; $('loadTxt').textContent = $('splashTxt').textContent = t; };
  prog(0.05, 'Chargement de la ville…'); await world.init(); prog(0.2, 'Chargement des véhicules…'); models = await new Models().load(); prog(0.4, 'Réseau routier…'); graph = await new Graph().load(); graph.world = world; const river = await fetch('data/river.json').then(r => r.json()).catch(() => null); graph.renderMap(-2450, -2800, 4900, 5600, 5, river);
  prog(0.7, 'Circulation…'); try { const m = await import('./traffic.js'); traffic = new m.Traffic(scene, world, graph, models, prof); traffic.places = LANDMARKS; await traffic.init(); roadField = new RoadField(world, traffic); traffic.onPedHit = () => { penalty(20, 'Piéton renversé'); if (missions) missions.onPedHit(); }; } catch (e) { console.warn('traffic unavailable', e); }
  if (traffic) try { const fm = await import('./facades.js'); facades = new fm.Facades(scene, world, traffic, prof, LANDMARKS); if (window.__bd) window.__bd.facades = facades; } catch (e) { console.warn('facades unavailable', e); }
  if (reflections) reflections.skip = () => { const out = []; const add = (M) => { if (M) for (const k in M) if (M[k] && M[k].isObject3D) out.push(M[k]); }; if (traffic) add(traffic.pm); if (facades) add(facades.m); if (streetProps) add(streetProps.m); if (solarLamps) add(solarLamps.m); if (bornes) out.push(bornes.mesh); return out; };
  if (traffic) try { const lm = await import('./solar_lamps.js'); solarLamps = new lm.SolarLamps(scene, world, traffic, prof, LANDMARKS); solarLamps.onFill = refreshLamps; } catch (e) { console.warn('lampadaires solaires indisponibles', e); }   // lampadaires solaires (js/solar_lamps.js)
  if (traffic) try { const sm = await import('./street_props.js'); streetProps = new sm.StreetProps(scene, world, traffic, facades, prof, LANDMARKS); } catch (e) { console.warn('street props unavailable', e); }   // panneaux, poteaux électriques, zébus (js/street_props.js)   // boutiques, enseignes, tôles, toits (js/facades.js)
  try { const km = await import('./kerbs.js'); world.kerbs = new km.Kerbs(); } catch (e) { console.warn('bordures indisponibles', e); }   // collision avec les bordures (js/kerbs.js)
  try { const bm = await import('./bornes.js'); bornes = new bm.Bornes(scene, world, prof); } catch (e) { console.warn('bornes rouge/blanc indisponibles', e); }   // bornes rouge/blanc le long du goudron (js/bornes.js, section kl des dalles)
  if (new URLSearchParams(location.search).get('roadgen') === 'code') try { const rm = await import('./road_gen.js'); roadGen = new rm.RoadGen(scene, world); } catch (e) { console.warn('routes en code indisponibles', e); }   // routes en code (js/road_gen.js) : DÉSACTIVÉ par défaut, les routes du modèle sont gardées ; test seulement avec ?roadgen=code
  try { const hm = await import('./hawkers.js'); hawkers = new hm.Hawkers(scene, world); } catch (e) { console.warn('vendeuses ambulantes indisponibles', e); }   // vendeuses autour du sotrama arrêté (js/hawkers.js)
  try { const pm = await import('./parking.js'); parking = new pm.Parking(scene, world, models); } catch (e) { console.warn('parkings indisponibles', e); }   // voitures garées (js/parking.js)
  bats = new Bats(scene, world, prof.bats || 150); setupBeacons();
  { // retours des joueurs : formulaire relié au tableur Google (js/feedback.js)
    let wasPaused = false; const qn = () => Object.keys(PROFILES).find(k => PROFILES[k] === prof) || 'auto', where = () => { let b = null, bd = 450*450; for (const l of LANDMARKS) { const d = (l.x - player.x)**2 + (l.z - player.z)**2; if (d < bd) { bd = d; b = l; } } return b ? b.name : 'Bamako'; };
    initFeedback({
      onOpen: () => { wasPaused = state.paused; state.paused = true; if (sound) sound.horn(false); input.keys.clear(); const T = input.touch; T.gas = T.brake = 0; T.hand = false; },
      onClose: () => { input.keys.clear(); input.takeEdges(); state.paused = wasPaused; },
      isPlaying: () => state.running && !state.paused,
      isCalm: () => state.running && !state.paused && !(player && player.speed > 6) && !(missions && missions.ui && missions.ui.card && missions.ui.card.style.visibility !== 'hidden' && missions.active),
      context: () => ({ vehicle: NAMES[sel.car] || sel.car, place: state.running && player ? where() : '', time: document.getElementById('clockPeriod') ? $('clockPeriod').textContent.split(' ')[0] : '', quality: qn(), fps: state.fps || 0, pos: state.running && player ? Math.round(player.x) + ',' + Math.round(-player.z) : '', screen: innerWidth + 'x' + innerHeight, version: String((world && world.man && world.man.v) || ''), cash: missions ? missions.ui.cash : 0 }),
    });
    for (const id of ['hudFeedback', 'fbPause', 'fbHome']) { const b = $(id); if (b) b.onclick = () => openFeedback({ trigger: id === 'hudFeedback' ? 'bouton jeu' : id === 'fbPause' ? 'pause' : 'menu' }); }
    mountMenuCard();
  }
  buildMenu(); { let r = null; try { r = sessionStorage.getItem('bd_resume'); sessionStorage.removeItem('bd_resume'); } catch (e) {} if (r) { try { Object.assign(sel, JSON.parse(r)); } catch (e) {} setTimeout(() => { if (!state.started) $('go').onclick(); }, 900); } } setupBigMap(); prog(1, 'Prêt'); $('play').disabled = false; $('exploreBtn').disabled = false; $('play').textContent = 'JOUER'; state.ready = true; requestAnimationFrame(frame); setTimeout(() => { $('splash').classList.add('out'); setTimeout(() => $('splash').remove(), 700); startPlayers(); }, 900);
  window.__game = { get ambience() { return ambience; }, get pnjSons() { return pnjSons; }, get missions() { return missions; }, get police() { return police; }, get player() { return player; }, get atmo() { return atmo; }, get world() { return world; }, get traffic() { return traffic; }, get bats() { return bats; }, get renderer() { return renderer; }, get toon() { return toon; }, get dyn() { return dyn; }, get reflections() { return reflections; }, get prof() { return prof; }, get scene() { return scene; }, sel, state, begin, startExplore, stopExplore, EX, get camera() { return camera; }, get cockpit() { return cockpit; } };
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
