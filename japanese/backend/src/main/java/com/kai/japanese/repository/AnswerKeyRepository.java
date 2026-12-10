package com.kai.japanese.repository;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.japanese.model.AnswerKey;

public interface AnswerKeyRepository extends JpaRepository<AnswerKey, AnswerKey.Key> {
}
