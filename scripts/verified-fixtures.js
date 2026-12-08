'use strict';

// Fixtures verified against UEFA's official Matchday 6 schedule for 2026-12-08.
// Kick-off times are stored in UTC. This is a date-evidence fallback only:
// a match is published only when PenguPlay also supplies a playable stream.
module.exports = [
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['villarreal'], away: ['sabah'], kickoffUtc: '2026-12-08T17:45:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['viking'], away: ['feyenoord'], kickoffUtc: '2026-12-08T17:45:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['barcelona', 'barca'], away: ['manchester city', 'man city'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['aston villa'], away: ['paris saint germain', 'paris saint-germain', 'psg'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['bayern', 'bayern munich', 'bayern munchen'], away: ['slavia praha', 'slavia prague'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['manchester united', 'man utd'], away: ['leipzig', 'rb leipzig'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['roma', 'as roma'], away: ['sporting', 'sporting cp'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['napoli'], away: ['club brugge', 'brugge'], kickoffUtc: '2026-12-08T20:00:00Z' },
  { date: '2026-12-08', competition: 'UEFA CHAMPIONS LEAGUE', home: ['aek athens', 'aek'], away: ['galatasaray'], kickoffUtc: '2026-12-08T20:00:00Z' }
];
