package com.kai.flashcard.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.kai.flashcard.dto.request.QuestionRequest;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionContent;
import com.kai.flashcard.model.QuestionContent.Option;
import com.kai.flashcard.model.QuestionType;

class QuestionRulesTest {

    private static QuestionRequest choice(List<Option> options, List<String> correct, Boolean multi) {
        return new QuestionRequest(null, QuestionType.CHOICE, "  Budget nghĩa là gì? ", null, options, correct, multi, null);
    }

    private static List<Option> abc() {
        return List.of(new Option("o1", "Hạn chót"), new Option("o2", " Ngân sách "), new Option("o3", "Kế hoạch chi"));
    }

    @Test
    void normalizesChoiceAndKeepsCorrectInOptionOrder() {
        QuestionRules.Normalized n = QuestionRules.normalize(choice(abc(), List.of("o3", "o2", "o3"), true), 0, 20);
        assertThat(n.prompt()).isEqualTo("Budget nghĩa là gì?");
        assertThat(n.content().options().get(1).text()).isEqualTo("Ngân sách");
        assertThat(n.content().correct()).containsExactly("o2", "o3");
        assertThat(n.content().multi()).isTrue();
        assertThat(n.content().answer()).isNull();
    }

    @Test
    void flashcardIgnoresChoiceFields() {
        var in = new QuestionRequest(null, QuestionType.FLASHCARD, "Deadline", " Hạn chót ", abc(), List.of("o1"), true, "");
        QuestionRules.Normalized n = QuestionRules.normalize(in, 0, 20);
        assertThat(n.content()).isEqualTo(new QuestionContent("Hạn chót", null, null, null, null));
    }

    @Test
    void rejectsInvalidChoice() {
        assertThatThrownBy(() -> QuestionRules.normalize(choice(List.of(new Option("o1", "A")), List.of("o1"), false), 2, 20))
                .isInstanceOf(ApiException.class).hasMessage("Question 3: needs at least 2 options.");
        assertThatThrownBy(() -> QuestionRules.normalize(choice(abc(), List.of("o1", "o2"), false), 0, 20))
                .hasMessageContaining("enable multiple choice");
        assertThatThrownBy(() -> QuestionRules.normalize(choice(abc(), List.of(), true), 0, 20))
                .hasMessageContaining("at least one correct option");
        assertThatThrownBy(() -> QuestionRules.normalize(choice(abc(), List.of("o9"), false), 0, 20))
                .hasMessageContaining("must be among the options");
        assertThatThrownBy(() -> QuestionRules.normalize(choice(abc(), List.of("o1"), false), 0, 2))
                .hasMessageContaining("allows at most 2 options");
        assertThatThrownBy(() -> QuestionRules.normalize(
                choice(List.of(new Option("o1", "Ngân  Sách"), new Option("o2", "ngân sách")), List.of("o1"), false), 0, 20))
                .hasMessageContaining("duplicate option");
        assertThatThrownBy(() -> QuestionRules.normalize(
                choice(List.of(new Option("o 1", "A"), new Option("o2", "B")), List.of("o2"), false), 0, 20))
                .hasMessageContaining("option ids");
    }

    @Test
    void gradesExactSetOnly() {
        QuestionContent c = new QuestionContent(null, abc(), List.of("o2", "o3"), true, null);
        assertThat(QuestionRules.grade(c, List.of("o3", "o2"))).isTrue();
        assertThat(QuestionRules.grade(c, List.of("o2"))).isFalse();
        assertThat(QuestionRules.grade(c, List.of("o1", "o2", "o3"))).isFalse();
        assertThat(QuestionRules.grade(c, List.of())).isFalse();
    }

    @Test
    void answerKeyChangeDetection() {
        QuestionContent base = new QuestionContent(null, abc(), List.of("o2"), false, null);
        List<Option> renamed = List.of(new Option("o1", "Hạn"), new Option("o2", "Ngân sách (n)"), new Option("o3", "Kế hoạch"));
        assertThat(QuestionRules.answerKeyChanged(QuestionType.CHOICE, base, QuestionType.CHOICE,
                new QuestionContent(null, renamed, List.of("o2"), false, "giải thích"))).isFalse();
        assertThat(QuestionRules.answerKeyChanged(QuestionType.CHOICE, base, QuestionType.CHOICE,
                new QuestionContent(null, abc(), List.of("o3"), false, null))).isTrue();
        assertThat(QuestionRules.answerKeyChanged(QuestionType.CHOICE, base, QuestionType.CHOICE,
                new QuestionContent(null, abc().subList(0, 2), List.of("o2"), false, null))).isTrue();
        assertThat(QuestionRules.answerKeyChanged(QuestionType.CHOICE, base, QuestionType.FLASHCARD,
                new QuestionContent("x", null, null, null, null))).isTrue();
        assertThat(QuestionRules.answerKeyChanged(QuestionType.FLASHCARD, new QuestionContent("a", null, null, null, null),
                QuestionType.FLASHCARD, new QuestionContent("b", null, null, null, null))).isFalse();
    }
}
