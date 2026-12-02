package com.kai.flashcard.service;

import java.util.Locale;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.dto.response.AdminSetDetail;
import com.kai.flashcard.dto.response.AdminSetPage;
import com.kai.flashcard.dto.response.AdminSetResponse;
import com.kai.flashcard.dto.response.QuestionResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.repository.QuestionRepository;
import com.kai.flashcard.repository.QuestionSetRepository;
import com.kai.flashcard.repository.SetShareRepository;

/**
 * Admin, read-only: every user's sets and their questions. There is deliberately no admin write path: editing still
 * goes through SetService / SetAccessService, where an admin is treated like anyone else (only the owner / EDIT shares).
 */
@Service
public class AdminSetService {

    public static final int MAX_PAGE_SIZE = 100;

    private final QuestionSetRepository sets;
    private final QuestionRepository questions;
    private final SetShareRepository shares;

    public AdminSetService(QuestionSetRepository sets, QuestionRepository questions, SetShareRepository shares) {
        this.sets = sets;
        this.questions = questions;
        this.shares = shares;
    }

    @Transactional(readOnly = true)
    public AdminSetPage list(String q, int page, int size) {
        int p = Math.max(0, page);
        int s = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        String needle = q == null ? "" : q.strip().toLowerCase(Locale.ROOT);
        if (needle.length() > 200) needle = needle.substring(0, 200);
        Page<QuestionSet> found = sets.adminSearch(needle, PageRequest.of(p, s));
        return new AdminSetPage(found.getContent().stream().map(x -> AdminSetResponse.of(x, shares.countBySetId(x.getId()))).toList(),
                found.getTotalElements(), p, s);
    }

    @Transactional(readOnly = true)
    public AdminSetDetail get(UUID id) {
        QuestionSet s = sets.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Question set not found."));
        return new AdminSetDetail(AdminSetResponse.of(s, shares.countBySetId(id)),
                questions.findBySetIdOrderByPositionAsc(id).stream().map(QuestionResponse::from).toList());
    }
}
