// Keep the optional editor dictionary off the sentence tokenization worker.
importScripts('./assets/kuromoji/kanji-readings-17.0.0.js');

self.onmessage = ({data: {id, characters}}) => {
 const readings = characters.map(character => self.yubanKanjiReadings[character]?.split(' ') || []);
 self.postMessage({id, readings});
};
