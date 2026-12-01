package com.kai.flashcard.service;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import com.kai.flashcard.model.Question;

/**
 * Where progress / flags / history are kept: a set (ids = question ids) or a subset (ids = subset item ids, each
 * pointing to a question of the parent). Built after the access check.
 *
 * @param id     set id or subset id (stored as set_id in the progress tables)
 * @param size   number of questions (saved with each history round)
 * @param lookup ids of this scope -> the question each one shows; unknown ids are left out
 */
public record StudyScope(UUID id, int size, Function<Collection<UUID>, Map<UUID, Question>> lookup) {
}
