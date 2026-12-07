package com.kai.flashcard.dto.request;

import java.util.List;
import java.util.UUID;

/**
 * Saves only what changed in a set (the big sets are slow to send whole). version: from the latest read; mismatch = 409.
 * <ul>
 *   <li>name: new name, or empty to keep it</li>
 *   <li>changed: edited questions (question.id set) and new ones (question.id empty, ref = the client's own key),
 *       each with its position in the set after the save</li>
 *   <li>deleted: ids of removed questions (with everyone's progress on them)</li>
 *   <li>order: only when questions were moved: every question after the save, existing ones by id, new ones by ref.
 *       Without it the others keep their order and new questions go in at their position.</li>
 * </ul>
 */
public record PatchSetRequest(String name, Long version, List<Item> changed, List<UUID> deleted, List<String> order) {

    public record Item(String ref, Integer position, QuestionRequest question) {
    }
}
