package com.kai.flashcard.service;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionFlag;
import com.kai.flashcard.repository.QuestionFlagRepository;

/**
 * Each person's own flags on questions they study. scope: a set (any role that can see it) or one of their subsets
 * (flags there belong to the subset, apart from the parent's).
 */
@Service
public class FlagService {

    private final QuestionFlagRepository flags;
    private final Clock clock;

    public FlagService(QuestionFlagRepository flags, Clock clock) {
        this.flags = flags;
        this.clock = clock;
    }

    /** Idempotent: flagging twice keeps one flag. */
    @Transactional
    public void flag(Caller caller, StudyScope scope, UUID questionId) {
        if (scope.lookup().apply(List.of(questionId)).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Question not found in this set.");
        }
        QuestionFlag.Key key = new QuestionFlag.Key(caller.userId(), questionId);
        if (!flags.existsById(key)) flags.save(new QuestionFlag(caller.userId(), questionId, scope.id(), clock.instant()));
    }

    /** Idempotent: removing a missing flag is fine. */
    @Transactional
    public void unflag(Caller caller, StudyScope scope, UUID questionId) {
        flags.findById(new QuestionFlag.Key(caller.userId(), questionId))
                .filter(f -> f.getSetId().equals(scope.id()))
                .ifPresent(flags::delete);
    }
}
