package com.kai.flashcard.model;

import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/**
 * One question of a subset. The item has its own id: progress, flags and history of the subset use it as the
 * question id, so they stay apart from the parent's (which use the question's own id).
 */
@Entity
@Table(name = "subset_items",
        uniqueConstraints = @UniqueConstraint(name = "uq_subset_item", columnNames = {"subset_id", "question_id"}),
        indexes = @Index(name = "ix_subset_items_question", columnList = "question_id"))
public class SubsetItem {

    @Id
    private UUID id;

    @Column(name = "subset_id", nullable = false)
    private UUID subsetId;

    @Column(name = "question_id", nullable = false)
    private UUID questionId;

    @Column(nullable = false)
    private int position;

    protected SubsetItem() {
    }

    public SubsetItem(UUID id, UUID subsetId, UUID questionId, int position) {
        this.id = id;
        this.subsetId = subsetId;
        this.questionId = questionId;
        this.position = position;
    }

    public UUID getId() { return id; }
    public UUID getSubsetId() { return subsetId; }
    public UUID getQuestionId() { return questionId; }
    public int getPosition() { return position; }

    public void setPosition(int position) { this.position = position; }
}
