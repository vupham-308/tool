package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/** A question in a set. The type-specific part lives in the JSON column "content". */
@Entity
@Table(name = "questions", indexes = @Index(name = "ix_questions_set", columnList = "set_id, position"))
public class Question {

    @Id
    private UUID id;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    @Column(nullable = false)
    private int position;

    @Enumerated(EnumType.STRING)
    @Column(name = "question_type", nullable = false, length = 20)
    private QuestionType type;

    @Column(nullable = false, length = 4000)
    private String prompt;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private QuestionContent content;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Question() {
    }

    public Question(UUID id, UUID setId, Instant now) {
        this.id = id;
        this.setId = setId;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getSetId() { return setId; }
    public int getPosition() { return position; }
    public QuestionType getType() { return type; }
    public String getPrompt() { return prompt; }
    public QuestionContent getContent() { return content; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void setPosition(int position) { this.position = position; }
    public void setType(QuestionType type) { this.type = type; }
    public void setPrompt(String prompt) { this.prompt = prompt; }
    public void setContent(QuestionContent content) { this.content = content; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
