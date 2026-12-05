// Molten
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Molten","shape":"cone","seconds":14,"base":"#1a0500","layers":[{"type":"fire","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffe9a0","b":"#ff3a00"},"p":{"height":8,"speed":4}},{"type":"blobs","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#ffd21a","b":"#ff5a00"},"p":{"count":6,"size":5,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
