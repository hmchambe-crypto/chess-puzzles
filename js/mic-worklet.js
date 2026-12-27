// Runs on the audio thread: passes the microphone's sound on to js/mic.js in small pieces.
class MicTap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel?.length) this.port.postMessage(channel.slice());
    return true;
  }
}
registerProcessor('mic-tap', MicTap);
