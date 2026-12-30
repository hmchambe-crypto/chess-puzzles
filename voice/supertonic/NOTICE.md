# Supertonic voice model

The model's files are not in this folder yet. While the voice is on trial, `voice-test/` loads them from
commit `c3514fbd7b21bd39882c9392203359559f1ea34e` of this repository, which is not part of the main branch. They move here
only if the voice passes its speed test on iPad and iPhone.

These files are the Supertonic 2 text-to-speech model by Supertone Inc.
(https://github.com/supertone-inc/supertonic), in the 8-bit ONNX packaging published by the
sherpa-onnx project (`sherpa-onnx-supertonic-tts-int8-2026-03-06` at
https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models). The four `.onnx` files and
`unicode_indexer.bin` are unchanged apart from their names. `voice-f1.bin` is the first voice
cut out of that package's `voice.bin` (12,800 + 128 little-endian 32-bit floats).

## Licence

The model is released under the **BigScience Open RAIL-M License** (August 18, 2022):
https://huggingface.co/Supertone/supertonic-2/blob/main/LICENSE

That licence allows use and redistribution, including in paid products, on these conditions:
anyone who receives the model gets a copy of the licence, notices are kept, and the use
restrictions below are passed on. By using the voice you agree not to use it:

- against the law, or to exploit or harm minors;
- to make or spread false information meant to harm others, or personal information that can harm someone;
- to pass off machine-made speech as anything else: it must be clear that the voice is computer-generated;
- to defame, disparage or harass, or to impersonate anyone without consent;
- for automated decisions that affect people's legal rights, or to discriminate against people;
- to give medical advice, or for law enforcement, justice, immigration or asylum decisions.

This is a summary. The licence text at the link above is what counts.
