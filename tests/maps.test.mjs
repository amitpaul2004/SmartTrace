import test from 'node:test';
import assert from 'node:assert/strict';
import { googleMapsUrl } from '../src/maps.ts';

const base = 'https://www.google.com/maps/search/?api=1&query=';

test('Maps links preserve each record at full precision', () => {
  assert.equal(googleMapsUrl('12.34567890123456789', '-73.123456789'), base + '12.34567890123456789,-73.123456789');
  assert.equal(googleMapsUrl(-1.2345678, 0), base + '-1.2345678,0');
});

test('Maps links accept geographic boundaries', () => {
  assert.equal(googleMapsUrl(-90, 180), base + '-90,180');
  assert.equal(googleMapsUrl(90, -180), base + '90,-180');
});

test('Invalid positions have no Maps link', () => {
  for (const value of [null, undefined, false, '', ' ', '0xff', '12&x=1', NaN, Infinity, -181, 181]) {
    assert.equal(googleMapsUrl(value, 0), null);
    assert.equal(googleMapsUrl(0, value), null);
  }
  assert.equal(googleMapsUrl(-90.001, 0), null);
  assert.equal(googleMapsUrl(90.001, 0), null);
});
