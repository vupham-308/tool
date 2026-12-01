package com.kai.users.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.kai.users.service.UserService;

/**
 * Lets other services (e.g. study-quiz before sharing) check that an email belongs to an account.
 * Any signed-in user may call it; the answer is only yes (204) / no (404), no profile data.
 */
@RestController
@RequestMapping("/api/users")
public class UserLookupController {

    private final UserService users;

    public UserLookupController(UserService users) {
        this.users = users;
    }

    @GetMapping("/exists")
    public ResponseEntity<Void> exists(@RequestParam(defaultValue = "") String email) {
        boolean found = !email.isBlank() && email.length() <= 254 && users.findByEmail(email).isPresent();
        return found ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }
}
