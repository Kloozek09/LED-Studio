// Koi Pond
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Koi Pond","shape":"cone","seconds":26,"base":"#011a24","layers":[{"type":"caustics","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#9af0e0","b":"#045a6a"},"p":{"scale":3,"speed":2,"sharp":5}},{"type":"blobs","start":0,"end":1,"fade":0.04,"opacity":0.9,"blend":"normal","colors":{"a":"#ffd21a","b":"#ff5a00"},"p":{"count":4,"size":3,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
