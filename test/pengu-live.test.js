'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  eventCompetition,
  eventPriority,
  isFootballEvent,
  extractEventDate,
  isTodayEvent,
  dateInUtc,
  directStreams,
  findVerifiedFixture
} = require('../scripts/pengu-live');

test('clasifica exclusivamente las tres competiciones de fútbol solicitadas', () => {
  assert.equal(
    eventCompetition('Real Madrid vs Bayern Munich - UEFA Champions League'),
    'UEFA CHAMPIONS LEAGUE'
  );
  assert.equal(
    eventCompetition('Barcelona vs Girona - LaLiga EA Sports'),
    'LA LIGA (ESPAÑA)'
  );
  assert.equal(
    eventCompetition('Club América vs Tigres - Liga MX'),
    'LIGA MX (MÉXICO)'
  );
});

test('prioriza Champions, LaLiga y Liga MX en ese orden', () => {
  assert.equal(eventPriority('UEFA Champions League'), 0);
  assert.equal(eventPriority('LaLiga EA Sports'), 1);
  assert.equal(eventPriority('Liga MX'), 2);
});

test('conserva otras competiciones y amistosos de fútbol', () => {
  assert.equal(eventCompetition('Real Madrid vs Bayern Munich - Friendly'), 'OTRAS COMPETICIONES');
  assert.equal(eventCompetition('Barcelona vs Sevilla - Copa del Rey football'), 'OTRAS COMPETICIONES');
  assert.equal(eventCompetition('México vs Estados Unidos - Amistoso fútbol'), 'OTRAS COMPETICIONES');
  assert.equal(eventCompetition('Club América vs Chivas - Friendly'), 'OTRAS COMPETICIONES');
});

test('excluye películas, series y contenido que no sea un partido de fútbol', () => {
  assert.equal(
    isFootballEvent({ name: 'Real Madrid vs Barcelona - LaLiga' }, 'Real Madrid vs Barcelona - LaLiga'),
    true
  );
  assert.equal(
    isFootballEvent({ name: 'LaLiga: resumen del partido' }, 'LaLiga series episode'),
    false
  );
  assert.equal(
    isFootballEvent({ name: 'Documental Champions' }, 'UEFA Champions League documentary'),
    false
  );
  assert.equal(
    isFootballEvent({ name: 'Sports channel 24/7' }, 'Sports channel 24/7'),
    false
  );
});

test('detecta fecha de evento en formato ISO o día/mes/año', () => {
  assert.equal(
    extractEventDate({ startDate: '2026-12-08T20:00:00Z' }),
    '2026-12-08'
  );
  assert.equal(
    extractEventDate({ description: 'Inicio: 08/12/2026 20:00' }),
    '2026-12-08'
  );
  assert.equal(extractEventDate({ name: 'Real Madrid vs Bayern' }), null);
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


test('convierte timestamps a la fecha calendario UTC', () => {
  assert.equal(
    extractEventDate({ startDate: '2026-12-09T01:30:00Z' }),
    '2026-12-09'
  );
  assert.equal(
    extractEventDate({ startDate: '2026-12-08T23:30:00-06:00' }),
    '2026-12-09'
  );
});

test('filtra por el día calendario UTC de 24 horas y no por idioma', () => {
  const today = new Date('2026-12-08T23:30:00Z');
  assert.equal(isTodayEvent({ startDate: '2026-12-08T23:59:00Z' }, today), true);
  assert.equal(isTodayEvent({ startDate: '2026-12-09T00:01:00Z' }, today), false);
  assert.equal(isTodayEvent({ name: 'Real Madrid vs Barcelona - LaLiga' }, today), false);
  assert.equal(dateInUtc(today), '2026-12-08');
});

test('reconoce metadatos de fútbol en distintos idiomas', () => {
  assert.equal(isFootballEvent({ name: 'Club América vs Tigres - Liga MX' }, 'Liga MX futebol'), true);
  assert.equal(isFootballEvent({ name: 'Real Madrid vs Bayern' }, 'UEFA Champions League football'), true);
});


test('excluye eventos fuera del día UTC y eventos sin fecha verificable', () => {
  const tomorrow = { startDate: '2026-12-09T20:00:00Z', name: 'Real Madrid vs Barcelona' };
  assert.equal(isTodayEvent(tomorrow, new Date('2026-12-08T12:00:00Z')), false);
  assert.equal(extractEventDate(tomorrow), '2026-12-09');
  assert.equal(isTodayEvent({ name: 'México vs Argentina - fútbol' }, new Date('2026-12-08T12:00:00-06:00')), false);
});

test('conserva cabeceras HTTP autorizadas de los streams PenguPlay', () => {
  const result = directStreams({ streams: [{
    title: 'Protected HLS',
    url: 'https://media.example/live.m3u8',
    headers: {
      Authorization: 'Bearer token',
      Referer: 'https://player.example/',
      'X-Unsafe': 'must-not-forward'
    }
  }] });
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].headers, {
    authorization: 'Bearer token',
    referer: 'https://player.example/'
  });
});


test('reconoce los nueve partidos UEFA verificados del 8 de diciembre aunque PenguPlay omita la fecha', () => {
  const now = new Date('2026-12-08T12:00:00-06:00');
  const fixture = findVerifiedFixture(
    { name: 'Barcelona vs Manchester City' },
    'pp-live football event',
    now
  );
  assert.ok(fixture);
  assert.equal(fixture.competition, 'UEFA CHAMPIONS LEAGUE');
  assert.equal(fixture.date, '2026-12-08');
  assert.equal(findVerifiedFixture(
    { name: 'Barcelona vs Manchester City' },
    'pp-live football event',
    new Date('2026-12-09T12:00:00Z')
  ), null);
  assert.equal(findVerifiedFixture(
    { name: 'Barcelona vs Real Madrid' },
    'pp-live football event',
    now
  ), null);
});
