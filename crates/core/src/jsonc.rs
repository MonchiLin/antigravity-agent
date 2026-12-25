//! agy's settings are JSON with comments and with commas at the end of lists. They are read
//! here the way agy does, and changed without losing what the user wrote around them.

use std::collections::HashSet;
use std::io;

use jsonc_parser::cst::{CstArray, CstInputValue, CstObject, CstRootNode};
use jsonc_parser::errors::{ParseError, ParseErrorKind};
use jsonc_parser::tokens::Token;
use jsonc_parser::{ParseOptions, Scanner, ScannerOptions};
use serde_json::{Map, Value};

/// What agy accepts besides plain JSON, tried with 1.5.28 and 1.6.4.
pub(crate) const LIKE_AGY: ParseOptions = ParseOptions {
    allow_comments: true,
    allow_trailing_commas: true,
    allow_loose_object_property_names: false,
    allow_missing_commas: false,
    allow_single_quoted_strings: false,
    allow_hexadecimal_numbers: false,
    allow_unary_plus_numbers: false,
    allow_bare_decimal_point_numbers: false,
    allow_non_finite_numbers: false,
    allow_extended_string_escapes: false,
};

/// Some editors put this at the beginning of a file.
const MARK: char = '\u{feff}';
/// Lists and objects inside of each other. More than anybody writes, and few enough to be
/// taken apart one inside of the other.
const DEEPEST: usize = 100;

/// The text of a file as agy sees it. An error when agy couldn't read it for a reason that
/// the parser doesn't know.
pub(crate) fn text(bytes: &[u8]) -> io::Result<String> {
    let text = plain(bytes);
    let mut depth = 0_usize;
    let mut last = None;
    let mut scanner = Scanner::new(&text, &SCAN);
    // What can't be scanned is for the parser to explain.
    while let Ok(Some(token)) = scanner.scan() {
        match token {
            Token::OpenBrace | Token::OpenBracket => depth += 1,
            Token::CloseBrace | Token::CloseBracket => depth = depth.saturating_sub(1),
            _ => {}
        }
        if depth > DEEPEST {
            return Err(invalid("Too many lists inside of each other"));
        }
        last = Some(matches!(token, Token::CommentLine(_)));
    }
    if last == Some(true) && !text.ends_with('\n') {
        return Err(invalid("The last line is a comment without a line end"));
    }
    Ok(text)
}

const SCAN: ScannerOptions = ScannerOptions {
    allow_single_quoted_strings: false,
    allow_hexadecimal_numbers: false,
    allow_unary_plus_numbers: false,
    allow_bare_decimal_point_numbers: false,
    allow_non_finite_numbers: false,
    allow_extended_string_escapes: false,
};

fn plain(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let mut rest = text.strip_prefix(MARK).unwrap_or(&text).chars().peekable();
    let mut seen = String::with_capacity(text.len());
    while let Some(c) = rest.next() {
        // Only a line feed ends a comment for agy, so this is a space like any other.
        let alone = c == '\r' && rest.peek() != Some(&'\n');
        seen.push(if alone { ' ' } else { c });
    }
    seen
}

fn invalid(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why)
}

/// What is wrong and where, but nothing that is in the file, because that can be a key.
fn explain(error: &ParseError) -> io::Error {
    let what = match error.kind() {
        // Some of these have a part of the text.
        ParseErrorKind::String(_) => "Invalid text in quotes".to_owned(),
        kind => kind.to_string(),
    };
    let (line, column) = (error.line_display(), error.column_display());
    invalid(&format!("{what} on line {line} column {column}"))
}

pub(crate) fn read(bytes: &[u8]) -> io::Result<Map<String, Value>> {
    let root = jsonc_parser::parse_to_serde_value(&text(bytes)?, &LIKE_AGY);
    match root.map_err(|error| explain(&error))? {
        // Nothing yet, or only comments.
        Value::Null => Ok(Map::new()),
        Value::Object(root) => Ok(root),
        _ => Err(invalid("Expected an object")),
    }
}

/// The text of a file after a change. Comments, the order and the spaces stay as they are.
pub(crate) fn write(before: &[u8], root: &Map<String, Value>) -> io::Result<String> {
    // The letters of another encoding would be lost.
    let before = std::str::from_utf8(before).map_err(|_| invalid("Not saved as UTF-8"))?;
    if let Some(text) = changed(before, root) {
        return Ok(text);
    }
    Ok(serde_json::to_string_pretty(root)?)
}

fn changed(before: &str, root: &Map<String, Value>) -> Option<String> {
    let seen = text(before.as_bytes()).ok()?;
    if seen.trim().is_empty() {
        return None;
    }
    let tree = CstRootNode::parse(&seen, &LIKE_AGY).ok()?;
    merge(&tree.object_value_or_create()?, root);
    let mut text = tree.to_string();
    // It has to say what was asked for, whatever the file looked like.
    if read(text.as_bytes()).ok()? != *root {
        return None;
    }
    if before.starts_with(MARK) {
        text.insert(0, MARK);
    }
    Some(text)
}

fn merge(object: &CstObject, wanted: &Map<String, Value>) {
    let mut known = HashSet::new();
    for property in object.properties() {
        let name = property.decoded_name().unwrap_or_default();
        let Some(value) = wanted.get(&name) else {
            property.remove();
            continue;
        };
        known.insert(name);
        match (value, property.object_value(), property.array_value()) {
            (Value::Object(fields), Some(object), _) => merge(&object, fields),
            (Value::Array(items), _, Some(list)) => merge_list(&list, items),
            _ if property.value().and_then(|v| v.to_serde_value()).as_ref() == Some(value) => {}
            _ => property.set_value(input(value)),
        }
    }
    for (name, value) in wanted.iter().filter(|(name, _)| !known.contains(*name)) {
        object.append(name, input(value));
    }
}

/// Takes out what isn't wanted any more, and adds the rest at the end.
fn merge_list(list: &CstArray, wanted: &[Value]) {
    let mut rest = wanted.iter().peekable();
    for item in list.elements() {
        let known = item.to_serde_value();
        if rest
            .next_if(|value| known.as_ref() == Some(*value))
            .is_none()
        {
            item.remove();
        }
    }
    for value in rest {
        list.append(input(value));
    }
}

fn input(value: &Value) -> CstInputValue {
    match value {
        Value::Null => CstInputValue::Null,
        Value::Bool(on) => CstInputValue::Bool(*on),
        Value::Number(number) => CstInputValue::Number(number.to_string()),
        Value::String(text) => CstInputValue::String(text.clone()),
        Value::Array(items) => CstInputValue::Array(items.iter().map(input).collect()),
        Value::Object(fields) => {
            let field = |(name, value): (&String, &Value)| (name.clone(), input(value));
            CstInputValue::Object(fields.iter().map(field).collect())
        }
    }
}
