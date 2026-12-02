package com.kai.mail.service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.kai.mail.config.AppProperties;
import com.kai.mail.exception.ApiException;

/**
 * Built-in templates (src/main/resources/templates/NAME.html), shared by every service:
 * <pre>
 * &lt;!-- subject: Chào {{name}} --&gt;
 * &lt;!-- about: what the template is for --&gt;
 * ...HTML with {{param}} and optional blocks {{#param}}...{{/param}} (only shown when param is given)...
 * </pre>
 * Values are HTML-escaped (new lines become &lt;br&gt;); params whose name ends with "Url" must be http(s) links.
 * {{brand}} and {{brandUrl}} are always available. The result is wrapped in _layout.html.
 */
@Service
public class TemplateService {

    private static final Pattern SUBJECT = Pattern.compile("<!--\\s*subject:\\s*(.*?)\\s*-->");
    private static final Pattern ABOUT = Pattern.compile("<!--\\s*about:\\s*(.*?)\\s*-->");
    private static final Pattern BLOCK = Pattern.compile("\\{\\{#([A-Za-z][A-Za-z0-9_]*)}}(.*?)\\{\\{/\\1}}", Pattern.DOTALL);
    private static final Pattern VAR = Pattern.compile("\\{\\{([A-Za-z][A-Za-z0-9_]*)}}");
    private static final Pattern COMMENT = Pattern.compile("<!--.*?-->\\s*", Pattern.DOTALL);

    /** A template: subject + body (before rendering), the params it uses and which are required (outside optional blocks). */
    public record Template(String name, String about, String subject, String body, List<String> params, List<String> required) {
    }

    public record Rendered(String subject, String html, String text) {
    }

    private final Map<String, Template> templates = new LinkedHashMap<>();
    private final String layout;
    private final AppProperties.Brand brand;

    public TemplateService(AppProperties props) throws IOException {
        this.brand = props.brand();
        String lay = null;
        for (Resource r : new PathMatchingResourcePatternResolver().getResources("classpath:templates/*.html")) {
            String file = r.getFilename();
            String src = read(r);
            if ("_layout.html".equals(file)) { lay = src; continue; }
            String name = file.substring(0, file.length() - ".html".length());
            Matcher s = SUBJECT.matcher(src);
            Matcher a = ABOUT.matcher(src);
            String subject = s.find() ? s.group(1) : name;
            String body = COMMENT.matcher(src).replaceAll("").strip();
            templates.put(name, new Template(name, a.find() ? a.group(1) : "", subject, body,
                    names(subject + body, false), names(subject + body, true)));
        }
        if (lay == null) throw new IllegalStateException("templates/_layout.html is missing");
        this.layout = lay;
    }

    public List<Template> all() {
        return List.copyOf(templates.values());
    }

    public Rendered render(String name, Map<String, Object> params) {
        Template t = templates.get(name);
        if (t == null) throw new ApiException(HttpStatus.BAD_REQUEST, "Unknown template \"" + name + "\". See GET /api/mail/templates.");
        Map<String, String> values = values(params);
        List<String> missing = t.required().stream().filter(k -> !values.containsKey(k)).toList();
        if (!missing.isEmpty()) throw new ApiException(HttpStatus.BAD_REQUEST, "Template \"" + name + "\" needs params: " + missing);
        String subject = fill(t.subject(), values, false);
        String body = fill(t.body(), values, true);
        return new Rendered(subject, wrap(subject, body), toText(body));
    }

    /** Puts body HTML into the shared layout (brand header + footer). */
    public String wrap(String title, String bodyHtml) {
        return layout.replace("{{title}}", escape(title)).replace("{{brand}}", escape(brand.name()))
                .replace("{{brandUrl}}", escape(brand.url())).replace("{{{content}}}", bodyHtml);
    }

    /** Plain-text version of some HTML (for mail clients that do not show HTML). */
    public static String toText(String html) {
        String t = html.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("(?i)</(p|div|h[1-6]|li|tr)>", "\n")
                .replaceAll("(?i)<a [^>]*href=\"([^\"]*)\"[^>]*>(.*?)</a>", "$2 ($1)").replaceAll("<[^>]+>", "");
        t = t.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&");
        return t.replaceAll("[ \\t]+\n", "\n").replaceAll("\n{3,}", "\n\n").strip();
    }

    // ---------- rendering ----------

    private Map<String, String> values(Map<String, Object> params) {
        Map<String, String> v = new LinkedHashMap<>();
        if (params != null) {
            for (Map.Entry<String, Object> e : params.entrySet()) {
                if (e.getValue() == null) continue;
                String s = String.valueOf(e.getValue());
                if (s.isBlank()) continue;
                if (e.getKey().endsWith("Url") && !s.matches("(?i)https?://\\S+")) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "Param \"" + e.getKey() + "\" must be an http(s) link.");
                }
                v.put(e.getKey(), s);
            }
        }
        v.putIfAbsent("brand", brand.name());
        v.putIfAbsent("brandUrl", brand.url());
        return v;
    }

    private static String fill(String src, Map<String, String> values, boolean html) {
        // Optional blocks first: kept (without the markers) only when their param is given
        String out = src;
        Matcher b;
        while ((b = BLOCK.matcher(out)).find()) {
            StringBuilder sb = new StringBuilder();
            b.reset();
            while (b.find()) b.appendReplacement(sb, Matcher.quoteReplacement(values.containsKey(b.group(1)) ? b.group(2) : ""));
            b.appendTail(sb);
            out = sb.toString();
        }
        Matcher m = VAR.matcher(out);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String v = values.getOrDefault(m.group(1), "");
            m.appendReplacement(sb, Matcher.quoteReplacement(html ? escape(v).replace("\n", "<br>") : v));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static List<String> names(String src, boolean requiredOnly) {
        String scan = requiredOnly ? BLOCK.matcher(src).replaceAll("") : src.replaceAll("\\{\\{[#/]", "{{");
        Set<String> out = new LinkedHashSet<>();
        Matcher m = VAR.matcher(scan);
        while (m.find()) if (!m.group(1).equals("brand") && !m.group(1).equals("brandUrl")) out.add(m.group(1));
        return new ArrayList<>(out);
    }

    public static String escape(String s) {
        StringBuilder b = new StringBuilder(s.length() + 16);
        for (char c : s.toCharArray()) {
            switch (c) {
                case '&' -> b.append("&amp;");
                case '<' -> b.append("&lt;");
                case '>' -> b.append("&gt;");
                case '"' -> b.append("&quot;");
                case '\'' -> b.append("&#39;");
                default -> b.append(c);
            }
        }
        return b.toString();
    }

    private static String read(Resource r) throws IOException {
        try (InputStream in = r.getInputStream()) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
