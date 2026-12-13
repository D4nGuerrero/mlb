use std::io::{self, BufRead, Write};

fn main() -> io::Result<()> {
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let input = line?;
        let data = diamond_core::run(input.as_bytes())
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
        out.write_all(&data)?;
        writeln!(out)?;
        out.flush()?;
    }
    Ok(())
}
