package com.kai.flashcard.service;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.Subset;
import com.kai.flashcard.model.SubsetItem;
import com.kai.flashcard.repository.QuestionRepository;
import com.kai.flashcard.repository.SubsetItemRepository;
import com.kai.flashcard.repository.SubsetRepository;

/** Builds the StudyScope of a set or of a subset, after checking that the caller may study it. */
@Service
public class StudyScopes {

    private final SetAccessService access;
    private final QuestionRepository questions;
    private final SubsetRepository subsets;
    private final SubsetItemRepository items;

    public StudyScopes(SetAccessService access, QuestionRepository questions, SubsetRepository subsets,
                       SubsetItemRepository items) {
        this.access = access;
        this.questions = questions;
        this.subsets = subsets;
        this.items = items;
    }

    /** Any role that can see the set. */
    @Transactional
    public StudyScope forSet(Caller caller, UUID setId) {
        QuestionSet set = access.require(caller, setId, SetRole.Need.VIEW).set();
        return new StudyScope(setId, set.getQuestionCount(), ids -> questions.findAllById(ids).stream()
                .filter(q -> q.getSetId().equals(setId))
                .collect(Collectors.toMap(Question::getId, Function.identity())));
    }

    /** Only the subset's owner, and only while they can still see the parent set. */
    @Transactional
    public StudyScope forSubset(Caller caller, UUID subsetId) {
        Subset s = ownSubset(caller, subsetId);
        access.require(caller, s.getParentId(), SetRole.Need.VIEW);
        List<SubsetItem> all = items.findBySubsetIdOrderByPositionAsc(subsetId);
        UUID parentId = s.getParentId();
        return new StudyScope(subsetId, all.size(), ids -> {
            Set<UUID> wanted = new HashSet<>(ids);
            Map<UUID, UUID> itemToQuestion = new HashMap<>();
            for (SubsetItem i : all) if (wanted.contains(i.getId())) itemToQuestion.put(i.getId(), i.getQuestionId());
            Map<UUID, Question> byQuestion = questions.findAllById(itemToQuestion.values()).stream()
                    .filter(q -> q.getSetId().equals(parentId))
                    .collect(Collectors.toMap(Question::getId, Function.identity()));
            Map<UUID, Question> out = new HashMap<>();
            itemToQuestion.forEach((item, q) -> { if (byQuestion.containsKey(q)) out.put(item, byQuestion.get(q)); });
            return out;
        });
    }

    /** The caller's own subset; other people's subsets are 404 (they are personal). */
    Subset ownSubset(Caller caller, UUID subsetId) {
        return subsets.findById(subsetId).filter(s -> s.getOwnerId().equals(caller.userId()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Subset not found."));
    }
}
