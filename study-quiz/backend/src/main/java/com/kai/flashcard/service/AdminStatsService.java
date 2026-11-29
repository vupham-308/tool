package com.kai.flashcard.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.dto.response.AdminStatsResponse;
import com.kai.flashcard.model.QuestionType;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.repository.QuestionRepository;
import com.kai.flashcard.repository.QuestionSetRepository;
import com.kai.flashcard.repository.SetShareRepository;

/** Totals for the admin dashboard (counts only, never reads content). */
@Service
public class AdminStatsService {

    private final QuestionSetRepository sets;
    private final QuestionRepository questions;
    private final QuestionProgressRepository progress;
    private final ProgressRoundRepository rounds;
    private final SetShareRepository shares;

    public AdminStatsService(QuestionSetRepository sets, QuestionRepository questions, QuestionProgressRepository progress,
                             ProgressRoundRepository rounds, SetShareRepository shares) {
        this.sets = sets;
        this.questions = questions;
        this.progress = progress;
        this.rounds = rounds;
        this.shares = shares;
    }

    @Transactional(readOnly = true)
    public AdminStatsResponse stats() {
        return new AdminStatsResponse(
                sets.count(),
                questions.count(),
                questions.countByType(QuestionType.FLASHCARD),
                questions.countByType(QuestionType.CHOICE),
                sets.countOwners(),
                progress.countLearners(),
                shares.count(),
                shares.countByGranteeUserIdIsNotNull(),
                progress.count(),
                rounds.count());
    }
}
