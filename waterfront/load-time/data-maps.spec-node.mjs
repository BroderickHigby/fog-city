// The pictures of a model that hold no colour, and how they reach the texture gate (data-maps.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ImageBitmapLoader } from 'three';
import { dataImages, modelMaps, smallDataMaps } from './data-maps.mjs';

const json = {
  textures: [
    { source: 0 }, // 0 colour
    { extensions: { EXT_texture_webp: { source: 1 } } }, // 1 normal
    { source: 2, extensions: { EXT_texture_webp: { source: 3 } } }, // 2 roughness, with its fallback
    { source: 4 }, // 3 lamp glow
    { source: 5 }, // 4 clear coat's normals
    { source: 6 }, // 5 specular tint
    { source: 0 }, // 6 the colour picture again, worn as shade
  ],
  materials: [
    { pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } }, normalTexture: { index: 1 }, emissiveTexture: { index: 3 }, occlusionTexture: { index: 6 } },
    { extensions: { KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatNormalTexture: { index: 4 } }, KHR_materials_specular: { specularColorTexture: { index: 5 } } } },
    { normalTexture: { index: 99 } },
  ],
};

test('normals, roughness and shade count; anything a colour slot wears does not', () => {
  assert.deepEqual([...dataImages(json)].sort(), [1, 2, 3, 5]);
  assert.equal(dataImages({}).size, 0);
});

function parserFor(file) {
  const loads = [], usual = new ImageBitmapLoader();
  const parser = { json: file, options: { crossOrigin: 'anonymous', requestHeader: {} }, textureLoader: usual, loadImageSource(index, loader) { loads.push([index, loader]); return this; } };
  return { parser, loads, usual };
}

test('only those pictures load with the fcData mark; the loader is otherwise the same', () => {
  const { parser, loads, usual } = parserFor(json);
  smallDataMaps(parser).beforeRoot();
  assert.equal(parser.loadImageSource(0, usual), parser, 'the parser stays the receiver');
  parser.loadImageSource(1, usual);
  parser.loadImageSource(3, usual);
  const other = {};
  parser.loadImageSource(1, other);
  assert.equal(loads[0][1], usual);
  assert.equal(loads[1][1].options.fcData, true);
  assert.equal(loads[1][1].options.premultiplyAlpha, usual.options.premultiplyAlpha);
  assert.equal(loads[2][1], loads[1][1], 'one loader for all of them');
  assert.equal(loads[3][1], other, 'a loader of its own (KTX2) is left alone');
  assert.equal(usual.options.fcData, undefined);
});

test('a model without such maps, or a browser without ImageBitmapLoader, is left as it is', () => {
  const plain = parserFor({ materials: [{}] }), before = plain.parser.loadImageSource;
  smallDataMaps(plain.parser).beforeRoot();
  assert.equal(plain.parser.loadImageSource, before);
  const old = parserFor(json), was = old.parser.loadImageSource;
  old.parser.textureLoader = {};
  smallDataMaps(old.parser).beforeRoot();
  assert.equal(old.parser.loadImageSource, was);
});

test('on a computer every picture of a model carries a mark, beside what the loader and other plugins ask for', () => {
  const { parser, usual } = parserFor(json), was = { ...usual.options };
  usual.setOptions({ ...usual.options, fcUrgent: true });
  modelMaps(parser).beforeRoot();
  assert.equal(parser.textureLoader, usual);
  assert.deepEqual(usual.options, { ...was, fcUrgent: true, fcModel: true });
  const old = parserFor(json); // (a browser without ImageBitmapLoader)
  old.parser.textureLoader = {};
  modelMaps(old.parser).beforeRoot();
  assert.deepEqual(old.parser.textureLoader, {});
});
