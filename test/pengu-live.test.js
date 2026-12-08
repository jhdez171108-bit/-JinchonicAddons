'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  eventCompetition,
  eventPriority,
  directStreams
} = require('../scripts/pengu-live');

test('prioriza UEFA Champions League sobre otros marcadores de equipos', () => {
  assert.equal(
    eventCompetition('Real Madrid vs Bayern Munich - UEFA Champions League'),
    'UEFA CHAMPIONS LEAGUE'
  );
  assert.equal(
    eventPriority('Real Madrid vs Bayern Munich - UEFA Champions League'),
    0
  );
});

test('identifica LaLiga y clubes españoles', () => {
  assert.equal(
    eventCompetition('Real Madrid vs Barcelona - LaLiga EA Sports'),
    'LA LIGA (ESPAÑA)'
  );
  assert.equal(
    eventCompetition('Real Sociedad vs Athletic Club'),
    'ESPAÑA - EVENTOS DE CLUBES Y SELECCIÓN'
  );
  assert.equal(
    eventPriority('Barcelona vs Sevilla - LaLiga'),
    1
  );
});

test('identifica Liga MX, clubes y selección de México', () => {
  assert.equal(
    eventCompetition('Club América vs Tigres - Liga MX'),
    'LIGA MX (MÉXICO)'
  );
  assert.equal(
    eventCompetition('México vs Estados Unidos - Amistoso internacional'),
    'MÉXICO - EVENTOS DE SELECCIÓN Y CLUBES'
  );
  assert.equal(
    eventPriority('Cruz Azul vs Chivas - Liga MX'),
    2
  );
});

test('excluye eventos de otras ligas y canales deportivos permanentes', () => {
  assert.equal(eventCompetition('Liverpool vs Arsenal - Premier League'), null);
  assert.equal(eventCompetition('Sportsnet PPV 33'), null);
  assert.equal(eventCompetition('Liverpool vs Arsenal - Spanish commentary'), null);
});

test('conserva solo fuentes HTTP(S) reproducibles y elimina duplicados', () => {
  const result = directStreams({
    streams: [
      { title: 'HLS', url: 'https://media.example/live.m3u8' },
      { title: 'Duplicate', url: 'https://media.example/live.m3u8' },
      { title: 'DASH', url: 'https://media.example/live.mpd' },
      { title: 'Not ready', url: 'https://media.example/other.m3u8', behaviorHints: { notWebReady: true } },
      { title: 'Invalid', url: 'javascript:alert(1)' },
      { title: 'Second source', url: 'http://backup.example/channel.ts' }
    ]
  });

  assert.equal(result.length, 2);
  assert.deepEqual(result.map(item => item.title), ['HLS', 'Second source']);
});
