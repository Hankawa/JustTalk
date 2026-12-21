import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessRegion, markOf, regionChoices, zoneCountry } from '../../src/shared/marks.ts';

test('the mark: Chinese of every kind is China, other languages their country or their code', () => {
  assert.deepEqual(markOf('zh'), { country: 'CN', code: 'ZH' });
  assert.equal(markOf('zh', 'TW')?.country, 'CN', 'traditional or simplified, as the owner decided');
  assert.equal(markOf('yue')?.country, 'CN');
  assert.equal(markOf('ja')?.country, 'JP');
  assert.equal(markOf('en')?.country, undefined, 'English without a country: its code, not a guessed flag');
  assert.equal(markOf('en')?.code, 'EN');
  assert.equal(markOf('en', 'GB')?.country, 'GB');
  assert.equal(markOf('en', 'MX')?.country, undefined, 'a country where the language is not one of ours is ignored');
  assert.equal(markOf('es', 'MX')?.country, 'MX');
  assert.equal(markOf('de')?.country, 'DE');
  assert.equal(markOf('de', 'AT')?.country, 'AT');
  assert.equal(markOf('ar')?.country, undefined);
  assert.equal(markOf(undefined), undefined);
});
test('first join takes a region only when the device says so reliably', () => {
  assert.equal(
    guessRegion('en', ['en-GB', 'en'], 'Asia/Shanghai'),
    'GB',
    'a region other than the default is a choice',
  );
  assert.equal(
    guessRegion('en', ['en-US'], 'Europe/London'),
    undefined,
    'everybody has en-US: not without a time zone that agrees',
  );
  assert.equal(guessRegion('en', ['en-US'], 'America/Chicago'), 'US');
  assert.equal(guessRegion('en', ['en'], 'Europe/London'), undefined, 'a time zone alone is not enough');
  assert.equal(guessRegion('es', ['es-MX'], 'Europe/Madrid'), 'MX');
  assert.equal(guessRegion('es', ['es-ES'], 'America/Mexico_City'), undefined);
  assert.equal(guessRegion('es', ['es-419']), undefined, 'Latin America as a whole is no country');
  assert.equal(guessRegion('pt', ['pt-PT']), 'PT');
  assert.equal(guessRegion('pt', ['pt_BR'], 'America/Sao_Paulo'), 'BR');
  assert.equal(guessRegion('en', ['zh-CN', 'en-AU']), 'AU', 'the tag of the language in question');
  assert.equal(guessRegion('zh', ['zh-CN']), undefined, 'no regions for Chinese');
  assert.equal(guessRegion('en', ['en-JP']), undefined, 'not one of the regions translation knows');
});
test('choices when the device cannot tell: its time zone and tags first', () => {
  assert.deepEqual(regionChoices('en', ['en-US'], 'Europe/London'), ['GB', 'US', 'AU', 'CA']);
  assert.deepEqual(regionChoices('en', ['en'], 'Asia/Shanghai'), ['US', 'GB', 'AU', 'CA']);
  assert.deepEqual(regionChoices('es', ['es'], 'America/Bogota', 3), ['CO', 'MX', 'ES']);
  assert.deepEqual(regionChoices('ja', ['ja']), []);
  assert.equal(zoneCountry('America/Argentina/Buenos_Aires'), 'AR');
  assert.equal(zoneCountry('America/Toronto'), 'CA');
  assert.equal(zoneCountry('Asia/Tokyo'), undefined);
});
test('others see the region as the variant of the language, not where somebody lives', async () => {
  const { variantName } = await import('../../src/shared/regions.ts');
  assert.equal(variantName('en', 'GB', 'en'), 'English (UK)');
  assert.equal(variantName('es', 'MX', 'en'), 'Spanish (Mexico)');
  assert.equal(variantName('en', 'GB', 'ru'), 'Английский (Британия)', 'starts with a capital letter');
  assert.equal(variantName('pt', 'BR', 'zh'), '葡萄牙语（巴西）');
});
