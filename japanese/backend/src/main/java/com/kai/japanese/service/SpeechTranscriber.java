package com.kai.japanese.service;

public interface SpeechTranscriber {
    enum Form { KANA, KANJI, HIRAGANA }
    String transcribe(byte[] wav, Form form);
}
