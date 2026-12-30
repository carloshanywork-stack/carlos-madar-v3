import test from 'node:test';
import assert from 'node:assert/strict';
import { convertInventoryQuantity } from '../../src/finance/unit-conversion.mjs';

test('Inventory conversion is exact, dimensional and refuses precision loss', () => {
  assert.equal(convertInventoryQuantity('250','centimeter','meter').quantity,'2.5000');
  assert.equal(convertInventoryQuantity('750','gram','kilogram').quantity,'0.7500');
  assert.equal(convertInventoryQuantity('5000','square_centimeter','square_meter').quantity,'0.5000');
  assert.throws(() => convertInventoryQuantity('1','gram','meter'),{code:'UNIT_CONVERSION_UNDEFINED'});
  assert.equal(convertInventoryQuantity('1','millimeter','meter').quantity,'0.0010');
  assert.throws(() => convertInventoryQuantity('0.01','millimeter','meter'),{code:'UNIT_CONVERSION_PRECISION'});
});
