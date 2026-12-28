namespace Budget.Application.StatementImports;

using System.Text;

/// <summary>
/// Splits one CSV line into fields: quoted fields may hold the delimiter, <c>""</c> is a literal quote.
/// As in RFC 4180, a quote opens a quoted field only at its start; mid-field it is plain text.
/// </summary>
internal static class CsvLine
{
    // ponytail: one physical line is one record; no bank in bank-import.md §2.1 puts newlines inside a quoted field.
    public static string[] Split(string line, char delimiter)
    {
        List<string> fields = [];
        StringBuilder field = new();
        var quoted = false;

        var i = 0;
        while (i < line.Length)
        {
            var c = line[i++];
            if (quoted)
            {
                if (c != '"')
                    field.Append(c);
                else if (i < line.Length && line[i] == '"')
                    field.Append(line[i++]);
                else
                    quoted = false;
            }
            else if (c == '"' && field.Length == 0)
                quoted = true;
            else if (c == delimiter)
            {
                fields.Add(field.ToString());
                field.Clear();
            }
            else
                field.Append(c);
        }

        fields.Add(field.ToString());
        return [.. fields];
    }

    /// <summary>
    /// The first character that is not white space in any field, as <see cref="Split"/> would read the line, or
    /// <see langword="null"/> when every field is blank. Keeps nothing of the line.
    /// </summary>
    public static char? FirstContent(string line, char delimiter)
    {
        var quoted = false;
        var fieldIsEmpty = true;

        var i = 0;
        while (i < line.Length)
        {
            var c = line[i++];
            if (quoted && c == '"')
            {
                if (i >= line.Length || line[i] != '"')
                {
                    quoted = false;
                    continue;
                }

                i++;
            }
            else if (!quoted && c == '"' && fieldIsEmpty)
            {
                quoted = true;
                continue;
            }
            else if (!quoted && c == delimiter)
            {
                fieldIsEmpty = true;
                continue;
            }

            if (!char.IsWhiteSpace(c))
                return c;
            fieldIsEmpty = false;
        }

        return null;
    }
}
