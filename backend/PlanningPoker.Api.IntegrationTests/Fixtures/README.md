# CSV-фикстуры

Если файл читается, первые три колонки назначаются ролям `TASK_ID`, `TITLE` и `FINAL_SP_TARGET`. Для `custom-attributes.csv` колонки 4–5 назначаются именованным атрибутам, для `youtrack-export.csv` — описанию и HTTP-ссылке. Тесты читают сами файлы через тот же серверный парсер.

| Файл | Ожидание |
| --- | --- |
| valid-tasks.csv | 2 корректные строки |
| localized-headers.csv | 1 корректная строка с кириллицей |
| custom-attributes.csv | 1 строка с двумя характеристиками |
| empty-file.csv | FILE_EMPTY |
| headers-only.csv | FILE_EMPTY |
| invalid-structure.csv | FILE_INVALID_FORMAT |
| row-errors.csv | 0 корректных строк, 2 ошибочные |
| duplicate-ids.csv | 1 корректная строка, 1 дубликат |
| mixed-results.csv | 2 корректные строки, ошибка на физической строке 5 после многострочного поля и пустой строки |
| no-final-sp-column.csv | MISSING_REQUIRED_COLUMN и подсказка |
| existing-final-sp-values.csv | 2 корректные строки, значения SP игнорируются |
| youtrack-export.csv | 1 корректная строка синтетического экспорта |

BOM проверяется отдельным тестом с байтовым потоком. HTTP-тесты также проверяют неверную кодировку и превышение лимитов.
